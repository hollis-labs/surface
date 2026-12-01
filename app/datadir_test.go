//go:build unix

package app

import (
	"bytes"
	"context"
	"fmt"
	"io/fs"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"testing/fstest"
	"time"

	"github.com/hollis-labs/surface/module"
)

// storeProbe is a module with a store, so a started app has a module database.
type storeProbe struct{ module.Base }

func (storeProbe) Manifest() module.Manifest {
	return module.Manifest{ID: "storeprobe", Title: "Store probe", Store: &module.Store{
		Migrations: fstest.MapFS{"0001_init.sql": {Data: []byte("CREATE TABLE probe (id INTEGER PRIMARY KEY);")}},
	}}
}

func init() { module.Register(storeProbe{}) }

// testPrivacy is privacy over the real files, logging to the returned buffer.
func testPrivacy(t *testing.T) (privacy, *bytes.Buffer) {
	t.Helper()
	var buf bytes.Buffer
	p := newPrivacy(func(string) string { return "" })
	p.log = slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelWarn}))
	return p, &buf
}

// tempDir is a temporary directory with its links resolved, as the walk reports paths.
func tempDir(t *testing.T) string {
	t.Helper()
	d, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func mode(t *testing.T, path string) os.FileMode {
	t.Helper()
	fi, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return fi.Mode().Perm()
}

func wantMode(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	if got := mode(t, path); got != want {
		t.Errorf("%s: mode %04o, want %04o", path, got, want)
	}
}

// write makes path with secret contents and mode m, whatever the umask.
func write(t *testing.T, path string, m os.FileMode) {
	t.Helper()
	if err := os.WriteFile(path, []byte("secret-contents"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, m); err != nil {
		t.Fatal(err)
	}
}

func mkdir(t *testing.T, path string, m os.FileMode) {
	t.Helper()
	if err := os.MkdirAll(path, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, m); err != nil {
		t.Fatal(err)
	}
}

// looseInstall is an older install's data directory: 0775 with 0644 databases and keys.
// It returns the paths it made, the directories first.
func looseInstall(t *testing.T, dir string) (dirs, files []string) {
	t.Helper()
	dirs = []string{dir, filepath.Join(dir, "modules"), filepath.Join(dir, "modules", "notes"),
		filepath.Join(dir, "modules", "workbench"), filepath.Join(dir, "modules", "workbench", "agents"),
		filepath.Join(dir, "agents"), filepath.Join(dir, "agents", "seats"), filepath.Join(dir, "agents", "seats", "s1")}
	mkdir(t, dirs[0], 0o775)
	for _, d := range dirs[1:] {
		mkdir(t, d, 0o755)
	}
	mkdir(t, dirs[len(dirs)-1], 0o750)
	files = []string{
		filepath.Join(dir, "surface.db"), filepath.Join(dir, "surface.db-wal"), filepath.Join(dir, "surface.db-shm"),
		filepath.Join(dir, "surface.db.open.lock"), filepath.Join(dir, "modules", "notes", "notes.db"),
		filepath.Join(dir, operatorKeyFile), filepath.Join(dir, "identity-signing.key"),
	}
	for _, f := range files {
		write(t, f, 0o644)
	}
	return dirs, files
}

func TestNewDataDirIsPrivate(t *testing.T) {
	p, logs := testPrivacy(t)
	dir := filepath.Join(tempDir(t), "share", "surface", "app")
	db := filepath.Join(dir, "surface.db")
	if err := p.secureDataDir(dir, db, nil); err != nil {
		t.Fatal(err)
	}
	wantMode(t, dir, 0o700)
	wantMode(t, filepath.Join(dir, "modules"), 0o700)
	wantMode(t, db, 0o600)
	if logs.Len() != 0 {
		t.Errorf("a new data directory logged: %s", logs)
	}
}

func TestLooseDataDirIsTightened(t *testing.T) {
	p, logs := testPrivacy(t)
	dir := filepath.Join(tempDir(t), "app")
	dirs, files := looseInstall(t, dir)
	other := filepath.Join(dir, "modules", "notes", "page.md") // not a database or key: left alone
	write(t, other, 0o644)

	if err := p.secureDataDir(dir, filepath.Join(dir, "surface.db"), []string{filepath.Join(dir, "identity-signing.key")}); err != nil {
		t.Fatal(err)
	}
	for _, d := range dirs {
		wantMode(t, d, 0o700)
	}
	for _, f := range files {
		wantMode(t, f, 0o600)
	}
	wantMode(t, other, 0o644)

	lines := strings.Split(strings.TrimSpace(logs.String()), "\n")
	if len(lines) != len(dirs)+len(files) {
		t.Fatalf("want one warning per path (%d), got %d:\n%s", len(dirs)+len(files), len(lines), logs)
	}
	for _, l := range lines {
		if !strings.Contains(l, "level=WARN") {
			t.Errorf("not a warning: %s", l)
		}
	}
	if !strings.Contains(logs.String(), "path="+dir+" mode=0775") || !strings.Contains(logs.String(), "path="+files[0]+" mode=0644") {
		t.Errorf("the warnings do not name the path and its old mode:\n%s", logs)
	}
	if strings.Contains(logs.String(), "secret-contents") {
		t.Error("a warning carries a file's contents")
	}

	// A second start finds nothing to do.
	logs.Reset()
	if err := p.secureDataDir(dir, filepath.Join(dir, "surface.db"), nil); err != nil || logs.Len() != 0 {
		t.Fatalf("second start: %v %s", err, logs)
	}
}

// An install made before this change, with the umask most systems use (022): a 0755 data
// directory with 0644 databases and keys. Upgrading tightens it in place and starts.
func TestUpgradeFrom0755IsTightened(t *testing.T) {
	p, logs := testPrivacy(t)
	dir := filepath.Join(tempDir(t), "app")
	mkdir(t, dir, 0o755)
	mkdir(t, filepath.Join(dir, "modules"), 0o755)
	db := filepath.Join(dir, "surface.db")
	key := filepath.Join(dir, operatorKeyFile)
	write(t, db, 0o644)
	write(t, key, 0o644)

	if err := p.secureDataDir(dir, db, nil); err != nil {
		t.Fatalf("an upgrade from 0755 must start: %v", err)
	}
	wantMode(t, dir, 0o700)
	wantMode(t, filepath.Join(dir, "modules"), 0o700)
	wantMode(t, db, 0o600)
	wantMode(t, key, 0o600)
	if !strings.Contains(logs.String(), "path="+dir+" mode=0755") {
		t.Errorf("the warning does not name the old 0755 mode:\n%s", logs)
	}
}

func TestUnfixableDataDirRefusesToStart(t *testing.T) {
	for _, tc := range []struct {
		name string
		set  func(*privacy)
		want string
	}{
		{"chmod refused", func(p *privacy) {
			p.chmod = func(string, os.FileMode) error { return &fs.PathError{Op: "chmod", Err: syscall.EPERM} }
		}, "could not be changed"},
		{"another owner", func(p *privacy) {
			p.owner = func(fs.FileInfo) (int, bool) { return p.uid + 1, true }
		}, "not this user"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, _ := testPrivacy(t)
			tc.set(&p)
			dir := filepath.Join(tempDir(t), "app")
			db := filepath.Join(dir, "surface.db")
			mkdir(t, dir, 0o700)
			mkdir(t, filepath.Join(dir, "modules"), 0o700)
			write(t, db, 0o644)
			err := p.secureDataDir(dir, db, nil)
			if err == nil {
				t.Fatal("started with a database others can read")
			}
			msg := err.Error()
			for _, w := range []string{db, "0644", tc.want, "chmod 600 " + db, AllowLooseDataDirEnv + "=1"} {
				if !strings.Contains(msg, w) {
					t.Errorf("the error does not say %q:\n%s", w, msg)
				}
			}
			wantMode(t, db, 0o644)
		})
	}

	// The escape hatch starts anyway, leaves the modes and says so.
	p, logs := testPrivacy(t)
	p.allowLoose = true
	p.chmod = func(string, os.FileMode) error { t.Fatal("chmod with the escape hatch set"); return nil }
	dir := filepath.Join(tempDir(t), "app")
	dirs, files := looseInstall(t, dir)
	if err := p.secureDataDir(dir, files[0], nil); err != nil {
		t.Fatal(err)
	}
	wantMode(t, dirs[0], 0o775)
	wantMode(t, files[0], 0o644)
	out := logs.String()
	if n := strings.Count(out, "level=WARN"); n != 1 || !strings.Contains(out, fmt.Sprintf("count=%d ", len(dirs)+len(files))) || !strings.Contains(out, "and ") {
		t.Errorf("want one warning summarizing the %d loose paths:\n%s", len(dirs)+len(files), out)
	}
}

// Many paths that cannot be tightened make one error: a count, the first few, and the fix.
func TestManyUnfixablePathsAreSummarized(t *testing.T) {
	p, _ := testPrivacy(t)
	p.chmod = func(string, os.FileMode) error { return &fs.PathError{Op: "chmod", Err: syscall.EPERM} }
	dir := filepath.Join(tempDir(t), "app")
	mkdir(t, dir, 0o700)
	mkdir(t, filepath.Join(dir, "modules"), 0o700)
	write(t, filepath.Join(dir, "surface.db"), 0o600)
	for i := range 40 {
		mkdir(t, filepath.Join(dir, "modules", fmt.Sprintf("m%02d", i)), 0o755)
	}
	err := p.secureDataDir(dir, filepath.Join(dir, "surface.db"), nil)
	if err == nil {
		t.Fatal("started")
	}
	msg := err.Error()
	if n := strings.Count(msg, " is mode 0755"); n != listProblems {
		t.Errorf("want the first %d paths listed, got %d:\n%s", listProblems, n, msg)
	}
	for _, w := range []string{"40 path(s)", fmt.Sprintf("and %d more", 40-listProblems), "chmod -R go-rwx " + dir, AllowLooseDataDirEnv + "=1"} {
		if !strings.Contains(msg, w) {
			t.Errorf("the error does not say %q:\n%s", w, msg)
		}
	}
	if strings.Count(msg, "\n") > listProblems+4 {
		t.Errorf("the error is a line per path:\n%s", msg)
	}
}

// On a read-only file system the error says so, and does not suggest a chmod.
func TestReadOnlyDataDirSaysSo(t *testing.T) {
	p, _ := testPrivacy(t)
	p.chmod = func(string, os.FileMode) error { return &fs.PathError{Op: "chmod", Err: syscall.EROFS} }
	dir := filepath.Join(tempDir(t), "app")
	mkdir(t, dir, 0o755)
	mkdir(t, filepath.Join(dir, "modules"), 0o700)
	write(t, filepath.Join(dir, "surface.db"), 0o644)
	err := p.secureDataDir(dir, filepath.Join(dir, "surface.db"), nil)
	if err == nil {
		t.Fatal("started")
	}
	msg := err.Error()
	if !strings.Contains(msg, "read-only") || strings.Contains(msg, "chmod") {
		t.Errorf("want a read-only error without a chmod:\n%s", msg)
	}
}

// A data directory that is a link is followed, once. Links inside it are not: their targets,
// outside the data directory, keep their modes, and each link is named in a warning.
func TestSymlinksInTheDataDirAreNotFollowed(t *testing.T) {
	p, logs := testPrivacy(t)
	base := tempDir(t)
	target := filepath.Join(base, "target")
	mkdir(t, target, 0o775)
	link := filepath.Join(base, "link")
	if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(base, "outside")
	mkdir(t, outside, 0o755)
	secret := filepath.Join(outside, "secret.txt")
	write(t, secret, 0o644)
	db := filepath.Join(outside, "other.db")
	write(t, db, 0o644)
	modDir := filepath.Join(outside, "inbox")
	mkdir(t, modDir, 0o755)
	modDB := filepath.Join(modDir, "inbox.db")
	write(t, modDB, 0o644)
	mkdir(t, filepath.Join(target, "modules"), 0o700)
	links := map[string]string{
		filepath.Join(target, operatorKeyFile):        secret,
		filepath.Join(target, "linked.db"):            db,
		filepath.Join(target, "modules", "inbox"):     modDir,
		filepath.Join(target, "identity-signing.key"): secret,
	}
	for l, to := range links {
		if err := os.Symlink(to, l); err != nil {
			t.Fatal(err)
		}
	}

	if err := p.secureDataDir(link, filepath.Join(link, "surface.db"), []string{filepath.Join(link, "identity-signing.key")}); err != nil {
		t.Fatalf("a link inside the data directory stopped the start: %v", err)
	}
	wantMode(t, target, 0o700)
	wantMode(t, filepath.Join(target, "surface.db"), 0o600)
	for _, x := range []struct {
		path string
		mode os.FileMode
	}{{outside, 0o755}, {secret, 0o644}, {db, 0o644}, {modDir, 0o755}, {modDB, 0o644}} {
		wantMode(t, x.path, x.mode)
	}
	out := logs.String()
	if !strings.Contains(out, "path="+target+" mode=0775") || !strings.Contains(out, "via="+link) {
		t.Errorf("the warning does not name the resolved data directory and the link:\n%s", out)
	}
	for l, to := range links {
		if !strings.Contains(out, "is a symbolic link; its target is not checked or changed\" path="+l+" target="+to+" ") {
			t.Errorf("no warning names the link %s:\n%s", l, out)
		}
	}
	if strings.Contains(out, "path="+outside) || strings.Contains(out, "path="+secret) || strings.Contains(out, "path="+modDB) {
		t.Errorf("a target outside the data directory was reported as changed:\n%s", out)
	}
}

// A key file the config names outside the data directory is checked where it is.
func TestConfiguredKeyOutsideTheDataDirIsTightened(t *testing.T) {
	p, logs := testPrivacy(t)
	base := tempDir(t)
	dir := filepath.Join(base, "app")
	key := filepath.Join(base, "keys", "signing.key")
	mkdir(t, filepath.Dir(key), 0o700)
	write(t, key, 0o644)
	if err := p.secureDataDir(dir, filepath.Join(dir, "surface.db"), []string{key}); err != nil {
		t.Fatal(err)
	}
	wantMode(t, key, 0o600)
	if !strings.Contains(logs.String(), "path="+key+" mode=0644") {
		t.Errorf("no warning names the key:\n%s", logs)
	}
}

// runApp starts an app with sign-in and a module store on dir, waits for it to serve, and
// returns its stop.
func runApp(t *testing.T, dir string) func() {
	t.Helper()
	env := map[string]string{"PRIVAPP_DATA_DIR": dir, "XDG_CONFIG_HOME": tempDir(t), "HOME": tempDir(t)}
	getenv := func(k string) string {
		if v, ok := env[k]; ok {
			return v
		}
		return os.Getenv(k)
	}
	cfg := Config{
		Name: "privapp", Title: "Private app", Modules: []string{"storeprobe"}, Auth: AuthIdentity,
		SubstrateModules: []string{"config", "logging", "health", "database", "cli", "auth", "identity", "httphost"},
		SubstrateConfigJSON: `{"database":{"sqlite":{"path":"surface.db"}},"httphost":{"addr":"127.0.0.1:0"},"logging":{"format":"text","level":"error"},` +
			`"auth":{"mode":"enforce"},"identity":{"key_file":"identity-signing.key","setup":"http","bcrypt_cost":4}}`,
	}
	ctx, cancel := context.WithCancel(context.Background())
	ready := make(chan struct{})
	done := make(chan error, 1)
	cfg.Ready = func(net.Addr) { close(ready) }
	go func() { done <- Run(ctx, cfg, getenv, []string{"serve"}) }()
	select {
	case <-ready:
	case err := <-done:
		cancel()
		t.Fatalf("app exited: %v", err)
	case <-time.After(30 * time.Second):
		cancel()
		t.Fatal("app did not start")
	}
	return func() {
		cancel()
		select {
		case <-done:
		case <-time.After(10 * time.Second):
		}
	}
}

func TestRunKeepsTheDataDirPrivate(t *testing.T) {
	check := func(t *testing.T, dir string) {
		t.Helper()
		wantMode(t, dir, 0o700)
		wantMode(t, filepath.Join(dir, "modules"), 0o700)
		wantMode(t, filepath.Join(dir, "modules", "storeprobe"), 0o700)
		for _, f := range []string{"surface.db", "surface.db-wal", "surface.db-shm", "identity-signing.key",
			filepath.Join("modules", "storeprobe", "storeprobe.db"), filepath.Join("modules", "storeprobe", "storeprobe.db-wal")} {
			wantMode(t, filepath.Join(dir, f), 0o600)
		}
	}
	t.Run("new", func(t *testing.T) {
		old := syscall.Umask(0o002) // a umask that would leave the database group- and other-readable
		defer syscall.Umask(old)
		dir := filepath.Join(tempDir(t), "data")
		stop := runApp(t, dir)
		defer stop()
		check(t, dir)
	})
	t.Run("loose", func(t *testing.T) {
		dir := filepath.Join(tempDir(t), "data")
		mkdir(t, dir, 0o775)
		db := filepath.Join(dir, "surface.db")
		if err := os.WriteFile(db, nil, 0o600); err != nil { // an empty file is a new database
			t.Fatal(err)
		}
		if err := os.Chmod(db, 0o644); err != nil { //nolint:gosec // an older install's loose database, to be tightened
			t.Fatal(err)
		}
		stop := runApp(t, dir)
		defer stop()
		check(t, dir)
	})
	// An install made with umask 022: every directory 0755, the databases, lock and key 0644,
	// and a directory nested inside a module's.
	t.Run("upgrade from 0755", func(t *testing.T) {
		dir := filepath.Join(tempDir(t), "data")
		nested := filepath.Join(dir, "modules", "storeprobe", "agents", "a1")
		for _, d := range []string{dir, filepath.Join(dir, "modules"), filepath.Join(dir, "modules", "storeprobe"), filepath.Dir(nested), nested} {
			mkdir(t, d, 0o755)
		}
		for _, f := range []string{"surface.db", "surface.db.open.lock", operatorKeyFile} {
			path := filepath.Join(dir, f)
			if err := os.WriteFile(path, nil, 0o600); err != nil { // an empty file is a new database
				t.Fatal(err)
			}
			if err := os.Chmod(path, 0o644); err != nil { //nolint:gosec // an older install's loose file, to be tightened
				t.Fatal(err)
			}
		}
		page := filepath.Join(dir, "modules", "storeprobe", "page.md") // the module's own file: left alone
		write(t, page, 0o644)
		stop := runApp(t, dir)
		defer stop()
		check(t, dir)
		wantMode(t, filepath.Dir(nested), 0o700)
		wantMode(t, nested, 0o700)
		wantMode(t, filepath.Join(dir, "surface.db.open.lock"), 0o600)
		wantMode(t, filepath.Join(dir, operatorKeyFile), 0o600)
		wantMode(t, page, 0o644)
	})
	t.Run("refused", func(t *testing.T) {
		defer func(c func(string, os.FileMode) error) { chmod = c }(chmod)
		chmod = func(path string, _ os.FileMode) error {
			return &fs.PathError{Op: "chmod", Path: path, Err: syscall.EPERM}
		}
		dir := filepath.Join(tempDir(t), "data")
		mkdir(t, dir, 0o775)
		mkdir(t, filepath.Join(dir, "modules"), 0o700)
		write(t, filepath.Join(dir, "surface.db"), 0o600)
		cfg := Config{Name: "privapp", SubstrateModules: []string{"config", "logging", "database", "cli"},
			SubstrateConfigJSON: `{"database":{"sqlite":{"path":"surface.db"}},"logging":{"level":"error"}}`}
		getenv := func(k string) string {
			if k == "PRIVAPP_DATA_DIR" {
				return dir
			}
			return os.Getenv(k)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := Run(ctx, cfg, getenv, []string{"serve"})
		if err == nil || !strings.Contains(err.Error(), dir+" is mode 0775") || !strings.Contains(err.Error(), "chmod 700 "+dir) {
			t.Fatalf("Run started with a loose data directory it could not tighten: %v", err)
		}
		if _, serr := os.Stat(filepath.Join(dir, "surface.db-wal")); serr == nil {
			t.Error("the database was opened before the refusal")
		}
	})
}
