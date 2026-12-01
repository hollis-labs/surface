package app

import (
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// The data directory holds the app's databases and keys: the identity tables, API keys, the
// operator key and the signing key. It is the running user's alone. At every start Run walks
// it and makes every directory 0700 and every database (with its -wal, -shm and -journal
// files), lock file and key file 0600, creating the directory, modules/ and the core database
// with those modes when they are missing and tightening what an older install left looser.
// Other files a module keeps are the module's to protect. A path this user cannot tighten
// (another owner, a refused chmod, a read-only file system) stops the start, unless
// SURFACE_ALLOW_LOOSE_DATA_DIR=1.
//
// Symbolic links: a data directory that is itself a link is followed, once, at the root. A
// link inside it is not followed: its target is left as it is and the link is named in a
// warning, since an operator may link a key or a module's directory elsewhere on purpose.
// Database and key paths the config names outside the data directory are checked where they
// point.

// AllowLooseDataDirEnv names the variable that, set to 1, lets the app start with a data
// directory, database or key file that others than its owner can read. Loose paths are then
// left as they are and summarized in one warning; new ones are still made private.
const AllowLooseDataDirEnv = "SURFACE_ALLOW_LOOSE_DATA_DIR"

const (
	privateDirMode  os.FileMode = 0o700
	privateFileMode os.FileMode = 0o600
)

// dbSuffixes are the files SQLite keeps beside a database; each holds its data. Substrate's
// database module adds ".open.lock".
var dbSuffixes = []string{"", "-wal", "-shm", "-journal", ".open.lock"}

// privateSuffixes name the files in the data directory that are made 0600 wherever they are:
// databases and what SQLite keeps beside them, lock files and keys.
var privateSuffixes = []string{".db", ".db-wal", ".db-shm", ".db-journal", ".lock", ".key"}

// listProblems is how many unfixable paths the start error lists before it counts the rest.
const listProblems = 5

// privacy makes and checks the data directory's modes. Its functions are the os ones except in
// tests.
type privacy struct {
	chmod func(string, os.FileMode) error
	// owner is the uid that owns fi, and whether fi says (it does not on every platform).
	owner func(fs.FileInfo) (int, bool)
	uid   int
	log   *slog.Logger
	// allowLoose is SURFACE_ALLOW_LOOSE_DATA_DIR=1.
	allowLoose bool
}

// chmod is os.Chmod; a test makes it fail to see Run refuse a start.
var chmod = os.Chmod

func newPrivacy(getenv func(string) string) privacy {
	return privacy{chmod: chmod, owner: fileOwner, uid: os.Geteuid(), log: slog.Default(), allowLoose: getenv(AllowLooseDataDirEnv) == "1"}
}

// problem is a loose path the start could not tighten.
type problem struct {
	path     string
	mode     os.FileMode
	want     os.FileMode
	why      string
	readOnly bool
}

// sweep is one start's check of the data directory.
type sweep struct {
	p          privacy
	root       string          // the data directory, its link resolved
	configured string          // the data directory as configured
	named      map[string]bool // database and key paths the config names, their parents resolved
	loose      []string        // with the escape hatch: paths left loose
	probs      []problem
}

// secureDataDir makes dataDir and modules/ in it (0700) and the core database dbPath (0600) when
// they are missing, then walks dataDir tightening what it must (see the comment at the top).
// keyFiles are the key files the config names (absolute; missing ones are skipped).
func (p privacy) secureDataDir(dataDir, dbPath string, keyFiles []string) error {
	if runtime.GOOS == "windows" {
		return nil // no permission bits to set
	}
	if err := p.mkdir(dataDir); err != nil {
		return fmt.Errorf("prepare the data directory %s: %w", dataDir, err)
	}
	if err := p.mkdir(filepath.Join(dataDir, "modules")); err != nil {
		return fmt.Errorf("prepare the data directory %s: %w", filepath.Join(dataDir, "modules"), err)
	}
	if err := p.create(dbPath); err != nil {
		return fmt.Errorf("prepare the database %s: %w", dbPath, err)
	}
	root, err := filepath.EvalSymlinks(dataDir)
	if err != nil {
		return fmt.Errorf("prepare the data directory %s: %w", dataDir, err)
	}
	s := &sweep{p: p, root: root, configured: dataDir, named: map[string]bool{}}
	var named []string
	for _, x := range dbSuffixes {
		named = append(named, dbPath+x)
	}
	named = append(named, keyFiles...)
	for i, n := range named {
		named[i] = resolveParent(n)
		s.named[named[i]] = true
	}

	err = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			if path == root {
				return err
			}
			return nil // a directory this user cannot list: its own mode was checked on the way in
		}
		switch {
		case d.Type()&fs.ModeSymlink != 0:
			s.link(path)
		case d.IsDir():
			s.entry(path, d, privateDirMode)
		case d.Type().IsRegular() && s.private(path):
			s.entry(path, d, privateFileMode)
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("check the data directory %s: %w", root, err)
	}
	// What the config names outside the data directory, checked where it points.
	for _, n := range named {
		if !within(root, n) {
			if fi, serr := os.Stat(n); serr == nil {
				s.check(n, fi, privateFileMode, n)
			}
		}
	}
	if s.p.allowLoose && len(s.loose) > 0 {
		s.p.log.Warn("data paths are readable by others than their owner; left as they are ("+AllowLooseDataDirEnv+"=1)",
			"count", len(s.loose), "paths", firstFew(s.loose))
	}
	return s.err()
}

// private says whether path, a regular file in the data directory, is one it makes 0600.
func (s *sweep) private(path string) bool {
	if s.named[path] || filepath.Base(path) == operatorKeyFile {
		return true
	}
	for _, x := range privateSuffixes {
		if strings.HasSuffix(path, x) {
			return true
		}
	}
	return false
}

// link is a symbolic link inside the data directory: never followed, its target left as it is.
// One naming a directory, a database or a key is named in a warning.
func (s *sweep) link(path string) {
	fi, err := os.Stat(path)
	if err != nil || (!fi.IsDir() && !s.private(path)) {
		return
	}
	target, _ := os.Readlink(path)
	s.p.log.Warn("data path is a symbolic link; its target is not checked or changed",
		"path", path, "target", target, "target_mode", fmt.Sprintf("%04o", fi.Mode().Perm()))
}

func (s *sweep) entry(path string, d fs.DirEntry, want os.FileMode) {
	fi, err := d.Info()
	if err != nil {
		return // gone since the directory was read
	}
	via := ""
	if path == s.root {
		via = s.configured // the data directory, when it is a link
	}
	s.check(path, fi, want, via)
}

// check takes the group and other bits off path when it has any, logging what it changed, or
// records why it could not. via is the configured path when it differs from path.
func (s *sweep) check(path string, fi fs.FileInfo, want os.FileMode, via string) {
	old := fi.Mode().Perm()
	if old&0o077 == 0 {
		return
	}
	if s.p.allowLoose {
		s.loose = append(s.loose, path)
		return
	}
	pr := problem{path: path, mode: old, want: want}
	if uid, ok := s.p.owner(fi); ok && uid != s.p.uid {
		pr.why = fmt.Sprintf("owned by uid %d, not this user (uid %d)", uid, s.p.uid)
		s.probs = append(s.probs, pr)
		return
	}
	now := old &^ 0o077
	if err := s.p.chmod(path, now); err != nil {
		pr.readOnly = isReadOnly(err)
		pr.why = "could not be changed: " + errText(err)
		if pr.readOnly {
			pr.why = "its file system is read-only"
		}
		s.probs = append(s.probs, pr)
		return
	}
	attrs := []any{"path", path, "mode", fmt.Sprintf("%04o", old), "now", fmt.Sprintf("%04o", now)}
	if via != "" && via != path {
		attrs = append(attrs, "via", via)
	}
	s.p.log.Warn("data path was readable by others than its owner; made private", attrs...)
}

// err is the start's error for the paths it could not tighten: the first few, a count of the
// rest, and what to do.
func (s *sweep) err() error {
	if len(s.probs) == 0 {
		return nil
	}
	var b strings.Builder
	fmt.Fprintf(&b, "the data directory %s is readable by others than its owner and %d path(s) in it cannot be made private:", s.root, len(s.probs))
	for i, pr := range s.probs {
		if i == listProblems {
			fmt.Fprintf(&b, "\n  and %d more", len(s.probs)-listProblems)
			break
		}
		fmt.Fprintf(&b, "\n  %s is mode %04o: %s", pr.path, pr.mode, pr.why)
	}
	var fixable, inside []problem
	readOnly := false
	for _, pr := range s.probs {
		if pr.readOnly {
			readOnly = true
			continue
		}
		fixable = append(fixable, pr)
		if within(s.root, pr.path) {
			inside = append(inside, pr)
		}
	}
	if len(fixable) > 0 {
		var cmds []string
		if len(inside) > 1 {
			cmds = append(cmds, "chmod -R go-rwx "+shellQuote(s.root))
		}
		for _, pr := range fixable {
			if len(inside) <= 1 || !within(s.root, pr.path) {
				cmds = append(cmds, fmt.Sprintf("chmod %o %s", pr.want, shellQuote(pr.path)))
			}
		}
		fmt.Fprintf(&b, "\nfix: run `%s` as the owner of those paths, or have them owned by the user that runs the app (uid %d)", strings.Join(cmds, " && "), s.p.uid)
	}
	if readOnly {
		b.WriteString("\nfix: the file system is read-only, so the app cannot make the paths private: make them private where it is writable (or mount it read-write for one start)")
	}
	fmt.Fprintf(&b, "\nor set %s=1 to start anyway", AllowLooseDataDirEnv)
	return errors.New(b.String())
}

// mkdir makes dir 0700 if it is missing, setting the mode itself rather than trusting the umask.
func (p privacy) mkdir(dir string) error {
	if _, err := os.Stat(dir); !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if err := os.MkdirAll(dir, privateDirMode); err != nil {
		return err
	}
	return p.chmod(dir, privateDirMode)
}

// create makes the empty file path 0600 if it is missing (SQLite takes an empty file as a new
// database, and gives its -wal and -shm files the database's mode).
func (p privacy) create(path string) error {
	if _, err := os.Stat(filepath.Dir(path)); errors.Is(err, fs.ErrNotExist) {
		return nil // an override elsewhere that does not exist yet: the database module reports it
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, privateFileMode) //nolint:gosec // the app's own database path
	if errors.Is(err, fs.ErrExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return p.chmod(path, privateFileMode)
}

// resolveParent is path with its directory's links resolved; the last element is kept as it
// is, so a link there is still seen as a link.
func resolveParent(path string) string {
	if dir, err := filepath.EvalSymlinks(filepath.Dir(path)); err == nil {
		return filepath.Join(dir, filepath.Base(path))
	}
	return path
}

// within says whether path is root or inside it.
func within(root, path string) bool {
	rel, err := filepath.Rel(root, path)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func firstFew(paths []string) string {
	if len(paths) <= listProblems {
		return strings.Join(paths, ", ")
	}
	return strings.Join(paths[:listProblems], ", ") + fmt.Sprintf(", and %d more", len(paths)-listProblems)
}

// errText is err without the path a *fs.PathError repeats.
func errText(err error) string {
	var pe *fs.PathError
	if errors.As(err, &pe) {
		return pe.Err.Error()
	}
	return err.Error()
}

// shellQuote quotes s for a shell when it needs it.
func shellQuote(s string) string {
	if !strings.ContainsAny(s, " \t\n'\"\\$`!*?[]{}()<>|&;#~") {
		return s
	}
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}
