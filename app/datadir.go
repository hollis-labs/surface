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
// operator key and the signing key. It is the running user's alone. At every start Run makes
// the directory and its modules/ directories 0700 and the databases (with their -wal, -shm and
// -journal files) and key files 0600, creating what is missing with those modes and tightening
// what an older install left looser. A path this user cannot tighten (another owner, or the
// chmod is refused) stops the start, unless SURFACE_ALLOW_LOOSE_DATA_DIR=1.

// AllowLooseDataDirEnv names the variable that, set to 1, lets the app start with a data directory or a database or key
// file that others than its owner can read. Loose paths are then left as they are and logged
// at warn; new ones are still made private.
const AllowLooseDataDirEnv = "SURFACE_ALLOW_LOOSE_DATA_DIR"

const (
	privateDirMode  os.FileMode = 0o700
	privateFileMode os.FileMode = 0o600
)

// dbSuffixes are the files SQLite keeps beside a database; each holds its data.
var dbSuffixes = []string{"", "-wal", "-shm", "-journal"}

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

// secureDataDir makes dataDir and modules/ in it (0700) and the core database dbPath (0600) when
// they are missing, then checks every directory, database and key file the app keeps there,
// with keyFiles (absolute paths; missing ones are skipped). See the comment at the top.
func (p privacy) secureDataDir(dataDir, dbPath string, keyFiles []string) error {
	if runtime.GOOS == "windows" {
		return nil // no permission bits to set
	}
	if err := p.mkdir(dataDir); err != nil {
		return fmt.Errorf("prepare the data directory %s: %w", dataDir, err)
	}
	modules := filepath.Join(dataDir, "modules")
	if err := p.mkdir(modules); err != nil {
		return fmt.Errorf("prepare the data directory %s: %w", modules, err)
	}
	if err := p.create(dbPath); err != nil {
		return fmt.Errorf("prepare the database %s: %w", dbPath, err)
	}

	dirs := []string{dataDir, modules}
	if entries, err := filepath.Glob(filepath.Join(modules, "*")); err == nil {
		for _, e := range entries {
			if fi, serr := os.Stat(e); serr == nil && fi.IsDir() {
				dirs = append(dirs, e)
			}
		}
	}
	var files []string
	for _, db := range dbFiles(dataDir, dbPath) {
		for _, s := range dbSuffixes {
			files = append(files, db+s)
		}
	}
	files = append(files, filepath.Join(dataDir, operatorKeyFile))
	files = append(files, keyFiles...)

	var problems []string
	seen := map[string]bool{}
	check := func(path string, want os.FileMode) {
		if msg := p.tighten(path, want, seen); msg != "" {
			problems = append(problems, msg)
		}
	}
	for _, d := range dirs {
		check(d, privateDirMode)
	}
	for _, f := range files {
		check(f, privateFileMode)
	}
	if len(problems) > 0 {
		return fmt.Errorf("the data directory is readable by others than its owner and cannot be made private:\n  %s\n"+
			"fix the modes as the owner (or chown the paths to the user that runs the app), or set %s=1 to start anyway",
			strings.Join(problems, "\n  "), AllowLooseDataDirEnv)
	}
	return nil
}

// dbFiles are the core database and every *.db in the data directory and in each module's.
func dbFiles(dataDir, dbPath string) []string {
	out := []string{dbPath}
	for _, pat := range []string{filepath.Join(dataDir, "*.db"), filepath.Join(dataDir, "modules", "*", "*.db")} {
		m, _ := filepath.Glob(pat)
		out = append(out, m...)
	}
	return out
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

// tighten takes the group and other bits off path (through a symlink, to what it names) when
// it has any, logging what it changed. It returns why it could not, or "".
func (p privacy) tighten(path string, want os.FileMode, seen map[string]bool) string {
	fi, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return ""
	}
	if err != nil {
		return fmt.Sprintf("%s: %v", path, err)
	}
	resolved := path
	if r, rerr := filepath.EvalSymlinks(path); rerr == nil {
		resolved = r
	}
	if seen[resolved] {
		return ""
	}
	seen[resolved] = true
	old := fi.Mode().Perm()
	if old&0o077 == 0 {
		return ""
	}
	attrs := []any{"path", resolved, "mode", fmt.Sprintf("%04o", old)}
	if resolved != path {
		attrs = append(attrs, "via", path)
	}
	if p.allowLoose {
		p.log.Warn("data path is readable by others than its owner; left as it is ("+AllowLooseDataDirEnv+"=1)", attrs...)
		return ""
	}
	fix := fmt.Sprintf("chmod %o %s", want, shellQuote(resolved))
	if uid, ok := p.owner(fi); ok && uid != p.uid {
		return fmt.Sprintf("%s is mode %04o and owned by uid %d, not this user (uid %d): run `%s` as its owner", resolved, old, uid, p.uid, fix)
	}
	if err := p.chmod(resolved, old&^0o077); err != nil {
		return fmt.Sprintf("%s is mode %04o and could not be changed (%v): run `%s` as its owner", resolved, old, err, fix)
	}
	p.log.Warn("data path was readable by others than its owner; made private", append(attrs, "now", fmt.Sprintf("%04o", old&^0o077))...)
	return ""
}

// shellQuote quotes s for a shell when it needs it.
func shellQuote(s string) string {
	if !strings.ContainsAny(s, " \t\n'\"\\$`!*?[]{}()<>|&;#~") {
		return s
	}
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}
