// Package places implements the core Places registry and safe filesystem boundary over
// local directories and remote SSH folders.
package places

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/hollis-labs/surface/module"
)

// Publisher announces place changes on the core event bus.
type Publisher interface {
	Publish(topic string, data any)
}

// Store persists places in the core database and executes safe local or remote operations.
type Store struct {
	db     *sql.DB
	pub    Publisher
	runner Runner
}

// New returns a Places store backed by the core database.
func New(db *sql.DB, pub Publisher) *Store {
	return &Store{db: db, pub: pub, runner: sshRunner{}}
}

// SetRunner overrides the SSH command runner (for tests).
func (s *Store) SetRunner(r Runner) {
	if r == nil {
		s.runner = sshRunner{}
		return
	}
	s.runner = r
}

const (
	defaultReadLimit = 2 << 20  // 2 MiB
	maxReadLimit     = 16 << 20 // 16 MiB
	maxWriteLimit    = 8 << 20  // 8 MiB
	maxGrepFileBytes = 1 << 20  // 1 MiB
	defaultGrepDepth = 8
	defaultGrepFiles = 2000
	defaultGrepLimit = 200
)

var (
	notSlug = regexp.MustCompile(`[^a-z0-9]+`)
	hostOK  = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9._@-]*$`)

	skipGrepDirs = map[string]bool{
		".git": true, ".hg": true, ".svn": true, "node_modules": true,
		".venv": true, "__pycache__": true, ".cache": true, ".ssh": true, ".gnupg": true,
	}
)

func (s *Store) changed(action, id string) {
	if s.pub != nil {
		s.pub.Publish(module.PlacesEventTopic, map[string]any{"action": action, "id": id})
	}
}

// List returns all registered places, oldest first.
func (s *Store) List(ctx context.Context) ([]module.Place, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, name, path, host, created_at FROM places ORDER BY created_at, id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []module.Place{}
	for rows.Next() {
		var p module.Place
		if scanErr := rows.Scan(&p.ID, &p.Name, &p.Path, &p.Host, &p.Created); scanErr != nil {
			return nil, scanErr
		}
		p.Remote = p.Host != ""
		out = append(out, p)
	}
	return out, rows.Err()
}

// Get returns one place by id.
func (s *Store) Get(ctx context.Context, id string) (module.Place, error) {
	id = strings.TrimSpace(id)
	var p module.Place
	err := s.db.QueryRowContext(ctx, `SELECT id, name, path, host, created_at FROM places WHERE id=?`, id).
		Scan(&p.ID, &p.Name, &p.Path, &p.Host, &p.Created)
	if errors.Is(err, sql.ErrNoRows) {
		return p, fmt.Errorf("%w: no place %q", module.ErrPlaceNotFound, id)
	}
	if err != nil {
		return p, err
	}
	p.Remote = p.Host != ""
	return p, nil
}

// Add registers a local folder or remote SSH folder as a place.
func (s *Store) Add(ctx context.Context, req module.PlaceAdd) (module.Place, error) {
	host := strings.TrimSpace(req.Host)
	dir := strings.TrimSpace(req.Path)
	name := strings.TrimSpace(req.Name)
	wantID := strings.TrimSpace(req.ID)

	if strings.ContainsAny(dir, "\x00\n\r") {
		return module.Place{}, errors.New("places: path contains a control character")
	}

	if host != "" {
		if !hostOK.MatchString(host) {
			return module.Place{}, fmt.Errorf("places: %q is not a valid ssh host alias or user@host", host)
		}
		if dir != "~" && !strings.HasPrefix(dir, "~/") && !strings.HasPrefix(dir, "/") {
			return module.Place{}, fmt.Errorf("places: remote path %q on %s must be absolute or start with ~/", dir, host)
		}
		if Sensitive(dir) {
			return module.Place{}, fmt.Errorf("%w: %s:%s cannot be a place", module.ErrPlaceSensitive, host, dir)
		}
		if name == "" {
			name = host + ":" + dir
		}
	} else {
		if dir == "~" || strings.HasPrefix(dir, "~/") {
			home, homeErr := os.UserHomeDir()
			if homeErr != nil {
				return module.Place{}, homeErr
			}
			dir = filepath.Join(home, strings.TrimPrefix(dir, "~"))
		}
		if !filepath.IsAbs(dir) {
			return module.Place{}, errors.New("places: local path must be absolute (like /srv/projects or ~/Documents)")
		}
		dir = filepath.Clean(dir)
		if Sensitive(dir) {
			return module.Place{}, fmt.Errorf("%w: %s cannot be a place", module.ErrPlaceSensitive, dir)
		}
		fi, statErr := os.Stat(dir)
		if statErr != nil || !fi.IsDir() {
			return module.Place{}, fmt.Errorf("%w: %s is not a directory on this machine", module.ErrPlaceNotFound, dir)
		}
		if name == "" {
			name = filepath.Base(dir)
		}
	}

	var id string
	if wantID != "" {
		id = slugify(wantID)
		if id == "" {
			return module.Place{}, errors.New("places: invalid id")
		}
		if _, err := s.Get(ctx, id); err == nil {
			return module.Place{}, fmt.Errorf("%w: place %q", module.ErrPlaceExists, id)
		} else if !errors.Is(err, module.ErrPlaceNotFound) {
			return module.Place{}, err
		}
	} else {
		base := slugify(name)
		if base == "" {
			base = "place"
		}
		id = base
		for n := 2; ; n++ {
			_, err := s.Get(ctx, id)
			if errors.Is(err, module.ErrPlaceNotFound) {
				break
			}
			if err != nil {
				return module.Place{}, err
			}
			id = fmt.Sprintf("%s-%d", base, n)
		}
	}

	p := module.Place{
		ID:      id,
		Name:    name,
		Path:    dir,
		Host:    host,
		Remote:  host != "",
		Created: time.Now().UTC().Format(time.RFC3339Nano),
	}
	if _, err := s.db.ExecContext(ctx,
		`INSERT INTO places (id, name, path, host, created_at) VALUES (?, ?, ?, ?, ?)`,
		p.ID, p.Name, p.Path, p.Host, p.Created,
	); err != nil {
		return module.Place{}, err
	}
	s.changed("added", p.ID)
	return p, nil
}

// Remove unregisters a place without touching any files on disk.
func (s *Store) Remove(ctx context.Context, id string) error {
	id = strings.TrimSpace(id)
	res, err := s.db.ExecContext(ctx, `DELETE FROM places WHERE id=?`, id)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return fmt.Errorf("%w: no place %q", module.ErrPlaceNotFound, id)
	}
	s.changed("removed", id)
	return nil
}

// LocalPath resolves rel inside a local place to its real on-disk path.
func (s *Store) LocalPath(ctx context.Context, id, rel string) (string, error) {
	p, err := s.Get(ctx, id)
	if err != nil {
		return "", err
	}
	if p.Remote {
		return "", fmt.Errorf("%w: %q is on remote host %s", module.ErrPlaceRemote, p.ID, p.Host)
	}
	l, err := locate(p, rel, true)
	if err != nil {
		return "", err
	}
	return l.Abs, nil
}

// Stat returns metadata for rel inside place id.
func (s *Store) Stat(ctx context.Context, id, rel string) (module.PlaceStat, error) {
	p, err := s.Get(ctx, id)
	if err != nil {
		return module.PlaceStat{}, err
	}
	if p.Remote {
		return s.remoteFor(p).stat(ctx, rel)
	}
	l, err := locate(p, rel, true)
	if err != nil {
		return module.PlaceStat{}, err
	}
	fi, err := os.Stat(l.Abs)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return module.PlaceStat{}, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, l.Rel)
		}
		return module.PlaceStat{}, err
	}
	lfi, _ := os.Lstat(filepath.Join(p.Path, filepath.FromSlash(l.Rel)))
	st := module.PlaceStat{
		Path:     l.Rel,
		Dir:      fi.IsDir(),
		Size:     fi.Size(),
		Modified: fi.ModTime().UTC().Format(time.RFC3339),
		Symlink:  lfi != nil && lfi.Mode()&os.ModeSymlink != 0,
	}
	if !st.Dir {
		st.Binary = isBinaryFile(l.Abs)
	}
	return st, nil
}

// ReadDir lists entries in rel inside place id, directories first then alphabetically.
func (s *Store) ReadDir(ctx context.Context, id, rel string, showHidden bool) ([]module.PlaceEntry, error) {
	p, err := s.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	if p.Remote {
		return s.remoteFor(p).readDir(ctx, rel, showHidden)
	}
	l, err := locate(p, rel, true)
	if err != nil {
		return nil, err
	}
	fi, err := os.Stat(l.Abs)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, l.Rel)
		}
		return nil, err
	}
	if !fi.IsDir() {
		return nil, fmt.Errorf("%w: %s", module.ErrPlaceNotDir, l.Rel)
	}
	entries, err := os.ReadDir(l.Abs)
	if err != nil {
		return nil, err
	}
	out := make([]module.PlaceEntry, 0, len(entries))
	for _, de := range entries {
		name := de.Name()
		if !showHidden && strings.HasPrefix(name, ".") {
			continue
		}
		childRel := name
		if l.Rel != "" {
			childRel = l.Rel + "/" + name
		}
		if Sensitive(childRel) {
			continue
		}
		childLoc, locErr := locate(p, childRel, true)
		if locErr != nil {
			continue
		}
		info, infoErr := os.Stat(childLoc.Abs)
		if infoErr != nil {
			continue
		}
		out = append(out, module.PlaceEntry{
			Name:     name,
			Path:     childRel,
			Dir:      info.IsDir(),
			Size:     info.Size(),
			Modified: info.ModTime().UTC().Format(time.RFC3339),
			Symlink:  de.Type()&os.ModeSymlink != 0,
		})
	}
	sortEntries(out)
	return out, nil
}

// ReadFile reads up to opts.MaxBytes from rel inside place id.
func (s *Store) ReadFile(ctx context.Context, id, rel string, opts module.PlaceReadOptions) ([]byte, bool, error) {
	p, err := s.Get(ctx, id)
	if err != nil {
		return nil, false, err
	}
	limit := clampReadLimit(opts.MaxBytes)
	if p.Remote {
		return s.remoteFor(p).readFile(ctx, rel, limit)
	}
	l, err := locate(p, rel, true)
	if err != nil {
		return nil, false, err
	}
	fi, err := os.Stat(l.Abs)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, false, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, l.Rel)
		}
		return nil, false, err
	}
	if fi.IsDir() {
		return nil, false, fmt.Errorf("%w: %s", module.ErrPlaceIsDir, l.Rel)
	}
	if !fi.Mode().IsRegular() {
		return nil, false, fmt.Errorf("places: %s is not a regular file", l.Rel)
	}
	f, err := os.Open(l.Abs) //nolint:gosec // path validated and contained by locate
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = f.Close() }()
	buf, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, false, err
	}
	truncated := int64(len(buf)) > limit
	if truncated {
		buf = buf[:limit]
	}
	return buf, truncated, nil
}

// WriteFile writes data to rel inside place id, creating parent folders when needed.
func (s *Store) WriteFile(ctx context.Context, id, rel string, data []byte, opts module.PlaceWriteOptions) (bool, error) {
	if int64(len(data)) > maxWriteLimit {
		return false, fmt.Errorf("%w: exceeds %d bytes", module.ErrPlaceTooLarge, maxWriteLimit)
	}
	p, err := s.Get(ctx, id)
	if err != nil {
		return false, err
	}
	if p.Remote {
		return s.remoteFor(p).writeFile(ctx, rel, data, opts)
	}
	l, err := locate(p, rel, true)
	if err != nil {
		return false, err
	}
	if l.Rel == "" {
		return false, fmt.Errorf("%w: cannot overwrite place root", module.ErrPlaceIsDir)
	}
	fi, statErr := os.Stat(l.Abs)
	switch {
	case statErr == nil:
		if fi.IsDir() {
			return false, fmt.Errorf("%w: %s", module.ErrPlaceIsDir, l.Rel)
		}
		if opts.CreateOnly {
			return false, fmt.Errorf("%w: %s", module.ErrPlaceExists, l.Rel)
		}
		if !fi.Mode().IsRegular() {
			return false, fmt.Errorf("places: %s is not a regular file", l.Rel)
		}
		if !opts.AllowBinary && isBinaryFile(l.Abs) {
			return false, fmt.Errorf("%w: %s", module.ErrPlaceBinary, l.Rel)
		}
		if err := atomicWriteFile(l.Abs, data, fi.Mode().Perm()); err != nil {
			return false, err
		}
		return false, nil
	case errors.Is(statErr, fs.ErrNotExist):
		if err := os.MkdirAll(filepath.Dir(l.Abs), 0o750); err != nil { //nolint:gosec // parent contained by locate
			return false, err
		}
		f, err := os.OpenFile(l.Abs, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600) //nolint:gosec // path contained by locate
		if err != nil {
			if errors.Is(err, fs.ErrExist) {
				return false, fmt.Errorf("%w: %s", module.ErrPlaceExists, l.Rel)
			}
			return false, err
		}
		_, werr := f.Write(data)
		cerr := f.Close()
		if werr != nil {
			_ = os.Remove(l.Abs)
			return false, werr
		}
		if cerr != nil {
			return false, cerr
		}
		return true, nil
	default:
		return false, statErr
	}
}

// Mkdir creates a directory (and any missing parents) at rel inside place id.
func (s *Store) Mkdir(ctx context.Context, id, rel string) error {
	p, err := s.Get(ctx, id)
	if err != nil {
		return err
	}
	if p.Remote {
		return s.remoteFor(p).mkdir(ctx, rel)
	}
	l, err := locate(p, rel, false)
	if err != nil {
		return err
	}
	if l.Rel == "" {
		return fmt.Errorf("%w: place root already exists", module.ErrPlaceExists)
	}
	if _, statErr := os.Lstat(l.Abs); statErr == nil {
		return fmt.Errorf("%w: %s", module.ErrPlaceExists, l.Rel)
	}
	return os.MkdirAll(l.Abs, 0o750) //nolint:gosec // path validated and contained by locate
}

// Rename moves fromRel to toRel within the same place id.
func (s *Store) Rename(ctx context.Context, id, fromRel, toRel string) error {
	p, err := s.Get(ctx, id)
	if err != nil {
		return err
	}
	if p.Remote {
		return s.remoteFor(p).rename(ctx, fromRel, toRel)
	}
	from, err := locate(p, fromRel, false)
	if err != nil {
		return err
	}
	to, err := locate(p, toRel, false)
	if err != nil {
		return err
	}
	if from.Rel == "" || to.Rel == "" {
		return fmt.Errorf("%w: cannot rename the place root", module.ErrPlaceOutside)
	}
	if _, statErr := os.Lstat(from.Abs); errors.Is(statErr, fs.ErrNotExist) {
		return fmt.Errorf("%w: %s", module.ErrPlaceNotFound, from.Rel)
	}
	if _, statErr := os.Lstat(to.Abs); statErr == nil {
		return fmt.Errorf("%w: %s", module.ErrPlaceExists, to.Rel)
	}
	if strings.HasPrefix(to.Abs, from.Abs+string(filepath.Separator)) {
		return fmt.Errorf("%w: cannot move a directory into itself", module.ErrPlaceOutside)
	}
	if fi, statErr := os.Stat(filepath.Dir(to.Abs)); statErr != nil || !fi.IsDir() {
		return fmt.Errorf("%w: destination directory does not exist", module.ErrPlaceNotFound)
	}
	return os.Rename(from.Abs, to.Abs)
}

// Delete removes a file, symlink, or empty directory at rel inside place id.
func (s *Store) Delete(ctx context.Context, id, rel string) error {
	p, err := s.Get(ctx, id)
	if err != nil {
		return err
	}
	if p.Remote {
		return s.remoteFor(p).del(ctx, rel)
	}
	l, err := locate(p, rel, false)
	if err != nil {
		return err
	}
	if l.Rel == "" {
		return fmt.Errorf("%w: cannot delete the place root", module.ErrPlaceOutside)
	}
	fi, err := os.Lstat(l.Abs)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("%w: %s", module.ErrPlaceNotFound, l.Rel)
		}
		return err
	}
	if fi.IsDir() {
		entries, rerr := os.ReadDir(l.Abs)
		if rerr != nil {
			return rerr
		}
		if len(entries) > 0 {
			return fmt.Errorf("%w: %s", module.ErrPlaceNotEmpty, l.Rel)
		}
	}
	return os.Remove(l.Abs)
}

// Grep searches text files under rel inside place id.
func (s *Store) Grep(ctx context.Context, id, rel string, opts module.PlaceGrepOptions) (module.PlaceGrepResult, error) {
	if opts.Query == "" {
		return module.PlaceGrepResult{}, errors.New("places: grep requires a non-empty query")
	}
	opts = normalizeGrepOptions(opts)
	p, err := s.Get(ctx, id)
	if err != nil {
		return module.PlaceGrepResult{}, err
	}
	if p.Remote {
		return s.remoteFor(p).grep(ctx, rel, opts)
	}
	l, err := locate(p, rel, true)
	if err != nil {
		return module.PlaceGrepResult{}, err
	}
	matcher, err := compileMatcher(opts)
	if err != nil {
		return module.PlaceGrepResult{}, err
	}
	res := module.PlaceGrepResult{Matches: []module.PlaceGrepMatch{}}
	rootReal, err := filepath.EvalSymlinks(p.Path)
	if err != nil {
		return res, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, p.Path)
	}
	walkErr := filepath.WalkDir(l.Abs, func(cur string, d fs.DirEntry, werr error) error {
		if werr != nil {
			return nil //nolint:nilerr // unreadable entries are skipped during search
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		relFromStart, rerr := filepath.Rel(l.Abs, cur)
		if rerr != nil {
			return nil //nolint:nilerr // skip entries whose relative path cannot be computed
		}
		depth := 0
		if relFromStart != "." {
			depth = strings.Count(filepath.ToSlash(relFromStart), "/") + 1
		}
		if d.IsDir() {
			if cur != l.Abs && (skipGrepDirs[strings.ToLower(d.Name())] || depth > opts.MaxDepth) {
				return filepath.SkipDir
			}
			return nil
		}
		if d.Type()&os.ModeSymlink != 0 {
			return nil
		}
		if opts.Glob != "" {
			if matched, merr := path.Match(opts.Glob, d.Name()); merr != nil || !matched {
				return nil
			}
		}
		relToRoot, rerr := filepath.Rel(rootReal, cur)
		if rerr != nil {
			return nil //nolint:nilerr // skip paths outside root
		}
		relSlash := filepath.ToSlash(relToRoot)
		if Sensitive(relSlash) || Sensitive(cur) {
			return nil
		}
		info, infoErr := d.Info()
		if infoErr != nil || !info.Mode().IsRegular() || info.Size() > maxGrepFileBytes {
			return nil //nolint:nilerr // skip unreadable or oversized files
		}
		if res.Scanned >= opts.MaxFiles {
			res.Truncated = true
			return fs.SkipAll
		}
		res.Scanned++
		if isBinaryFile(cur) {
			return nil
		}
		f, openErr := os.Open(cur) //nolint:gosec // path is inside rootReal and filtered by Sensitive
		if openErr != nil {
			return nil //nolint:nilerr // skip unreadable files
		}
		defer func() { _ = f.Close() }()
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 0, 64<<10), maxGrepFileBytes)
		lineNo := 0
		for sc.Scan() {
			lineNo++
			line := sc.Text()
			if matcher(line) {
				res.Matches = append(res.Matches, module.PlaceGrepMatch{
					Path: relSlash,
					Line: lineNo,
					Text: line,
				})
				if len(res.Matches) >= opts.Limit {
					res.Truncated = true
					return fs.SkipAll
				}
			}
		}
		return nil
	})
	if walkErr != nil && !errors.Is(walkErr, fs.SkipAll) {
		return res, walkErr
	}
	return res, nil
}

// Helpers

type loc struct {
	Place module.Place
	Rel   string
	Abs   string
}

func slugify(s string) string {
	return strings.Trim(notSlug.ReplaceAllString(strings.ToLower(strings.TrimSpace(s)), "-"), "-")
}

func clampReadLimit(v int64) int64 {
	if v <= 0 {
		return defaultReadLimit
	}
	if v > maxReadLimit {
		return maxReadLimit
	}
	return v
}

func normalizeGrepOptions(o module.PlaceGrepOptions) module.PlaceGrepOptions {
	if o.MaxDepth <= 0 {
		o.MaxDepth = defaultGrepDepth
	}
	if o.MaxDepth > 32 {
		o.MaxDepth = 32
	}
	if o.MaxFiles <= 0 {
		o.MaxFiles = defaultGrepFiles
	}
	if o.MaxFiles > 20000 {
		o.MaxFiles = 20000
	}
	if o.Limit <= 0 {
		o.Limit = defaultGrepLimit
	}
	if o.Limit > 2000 {
		o.Limit = 2000
	}
	return o
}

func compileMatcher(o module.PlaceGrepOptions) (func(string) bool, error) {
	if o.Regex {
		pat := o.Query
		if o.CaseInsensitive {
			pat = "(?i)" + pat
		}
		re, err := regexp.Compile(pat)
		if err != nil {
			return nil, fmt.Errorf("places: invalid grep regex: %w", err)
		}
		return re.MatchString, nil
	}
	if o.CaseInsensitive {
		q := strings.ToLower(o.Query)
		return func(s string) bool { return strings.Contains(strings.ToLower(s), q) }, nil
	}
	q := o.Query
	return func(s string) bool { return strings.Contains(s, q) }, nil
}

func cleanRel(rel string) (string, error) {
	if rel == "" || rel == "." || rel == "/" {
		return "", nil
	}
	if strings.HasPrefix(rel, "/") {
		return "", fmt.Errorf("%w: %q is absolute; give a path relative to the place", module.ErrPlaceOutside, rel)
	}
	c := path.Clean(rel)
	if c == "." {
		return "", nil
	}
	if !filepath.IsLocal(filepath.FromSlash(c)) {
		return "", fmt.Errorf("%w: %q leaves the place", module.ErrPlaceOutside, rel)
	}
	return c, nil
}

func locate(p module.Place, rel string, follow bool) (loc, error) {
	rel, err := cleanRel(rel)
	if err != nil {
		return loc{}, err
	}
	root, err := filepath.EvalSymlinks(p.Path)
	if err != nil {
		return loc{}, fmt.Errorf("%w: place %q (%s) is not available", module.ErrPlaceNotFound, p.ID, p.Path)
	}
	l := loc{Place: p, Rel: rel, Abs: root}
	if rel != "" {
		target := filepath.Join(root, filepath.FromSlash(rel))
		if follow {
			l.Abs, err = evalExisting(target)
		} else {
			l.Abs, err = evalExisting(filepath.Dir(target))
			l.Abs = filepath.Join(l.Abs, filepath.Base(target))
		}
		if err != nil {
			return loc{}, err
		}
	}
	if l.Abs != root && !strings.HasPrefix(l.Abs, root+string(filepath.Separator)) {
		return loc{}, fmt.Errorf("%w: %q leads outside %s through a symlink", module.ErrPlaceOutside, rel, p.Name)
	}
	if Sensitive(rel) || Sensitive(l.Abs) {
		return loc{}, fmt.Errorf("%w (%s)", module.ErrPlaceSensitive, rel)
	}
	return l, nil
}

func evalExisting(p string) (string, error) {
	resolved, err := filepath.EvalSymlinks(p)
	if err == nil {
		return resolved, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	if _, lerr := os.Lstat(p); lerr == nil { //nolint:gosec // metadata check only; containment verified by caller
		return "", fmt.Errorf("%w: %s is a broken symlink", module.ErrPlaceNotFound, filepath.Base(p))
	}
	parent := filepath.Dir(p)
	if parent == p {
		return "", err
	}
	resolved, err = evalExisting(parent)
	if err != nil {
		return "", err
	}
	return filepath.Join(resolved, filepath.Base(p)), nil
}

func isBinaryFile(abs string) bool {
	f, err := os.Open(abs) //nolint:gosec // path validated by caller
	if err != nil {
		return false
	}
	defer func() { _ = f.Close() }()
	buf := make([]byte, 8000)
	n, _ := f.Read(buf)
	return bytes.IndexByte(buf[:n], 0) >= 0
}

func atomicWriteFile(abs string, data []byte, perm fs.FileMode) error {
	dir := filepath.Dir(abs)
	tmp, err := os.CreateTemp(dir, "."+filepath.Base(abs)+".*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	if _, err = tmp.Write(data); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err = tmp.Chmod(perm); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err = tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err = os.Rename(tmpPath, abs); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

func sortEntries(out []module.PlaceEntry) {
	sort.Slice(out, func(i, j int) bool {
		if out[i].Dir != out[j].Dir {
			return out[i].Dir
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
}

var _ module.Places = (*Store)(nil)
