package places

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/hollis-labs/surface/core/internal/storage"
	"github.com/hollis-labs/surface/module"
)

type fakePub struct {
	topics []string
}

func (p *fakePub) Publish(topic string, _ any) { p.topics = append(p.topics, topic) }

type localShRunner struct{}

func (localShRunner) Run(ctx context.Context, _ string, argv []string, stdin []byte, limit int) (RunResult, error) {
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...) //nolint:gosec // test runner executes remoteScript locally
	return ExecuteCommand(cmd, stdin, limit)
}

func openTestStore(t *testing.T) (*Store, *fakePub) {
	t.Helper()
	ctx := context.Background()
	db, err := storage.Open(ctx, filepath.Join(t.TempDir(), "surface.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if err := storage.MigrateCore(ctx, db); err != nil {
		t.Fatal(err)
	}
	pub := &fakePub{}
	st := New(db, pub)
	st.SetRunner(localShRunner{})
	return st, pub
}

func TestPlacesRegistryCRUDAndEvents(t *testing.T) {
	ctx := context.Background()
	st, pub := openTestStore(t)
	dir := t.TempDir()

	p1, err := st.Add(ctx, module.PlaceAdd{Name: "Notes", Path: dir})
	if err != nil {
		t.Fatalf("Add local: %v", err)
	}
	if p1.ID != "notes" || p1.Remote || p1.Host != "" {
		t.Fatalf("unexpected local place: %+v", p1)
	}

	// Second place with same name gets suffixed slug.
	p2, err := st.Add(ctx, module.PlaceAdd{Name: "Notes", Path: dir})
	if err != nil {
		t.Fatalf("Add duplicate name: %v", err)
	}
	if p2.ID != "notes-2" {
		t.Fatalf("expected notes-2, got %q", p2.ID)
	}

	// Remote SSH place.
	p3, err := st.Add(ctx, module.PlaceAdd{ID: "remote-docs", Name: "Box Docs", Host: "devbox", Path: "/srv/docs"})
	if err != nil {
		t.Fatalf("Add remote: %v", err)
	}
	if !p3.Remote || p3.Host != "devbox" || p3.ID != "remote-docs" {
		t.Fatalf("unexpected remote place: %+v", p3)
	}

	// Explicit duplicate ID fails with ErrPlaceExists.
	if _, dupErr := st.Add(ctx, module.PlaceAdd{ID: "remote-docs", Host: "devbox", Path: "/srv/other"}); !errors.Is(dupErr, module.ErrPlaceExists) {
		t.Fatalf("expected ErrPlaceExists, got %v", dupErr)
	}

	// Sensitive root refused.
	sshDir := filepath.Join(t.TempDir(), ".ssh")
	if mkErr := os.MkdirAll(sshDir, 0o700); mkErr != nil {
		t.Fatal(mkErr)
	}
	if _, sensErr := st.Add(ctx, module.PlaceAdd{Name: "SSH", Path: sshDir}); !errors.Is(sensErr, module.ErrPlaceSensitive) {
		t.Fatalf("expected ErrPlaceSensitive for .ssh, got %v", sensErr)
	}

	list, err := st.List(ctx)
	if err != nil || len(list) != 3 {
		t.Fatalf("List = %v (%d), err=%v", list, len(list), err)
	}

	if _, remErr := st.LocalPath(ctx, p3.ID, ""); !errors.Is(remErr, module.ErrPlaceRemote) {
		t.Fatalf("expected ErrPlaceRemote for remote LocalPath, got %v", remErr)
	}
	gotLocal, err := st.LocalPath(ctx, p1.ID, "")
	if err != nil || gotLocal == "" {
		t.Fatalf("LocalPath(local) = %q, err=%v", gotLocal, err)
	}

	if err := st.Remove(ctx, p2.ID); err != nil {
		t.Fatalf("Remove: %v", err)
	}
	if err := st.Remove(ctx, p2.ID); !errors.Is(err, module.ErrPlaceNotFound) {
		t.Fatalf("expected ErrPlaceNotFound on second remove, got %v", err)
	}
	if len(pub.topics) != 4 {
		t.Fatalf("expected 4 places.changed events, got %v", pub.topics)
	}
}

func TestPlacesOperationsParityLocalAndRemote(t *testing.T) {
	for _, tc := range []struct {
		name   string
		remote bool
	}{
		{name: "local", remote: false},
		{name: "remote", remote: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			st, _ := openTestStore(t)
			root := t.TempDir()
			outside := t.TempDir()
			if err := os.WriteFile(filepath.Join(outside, "escape.txt"), []byte("nope"), 0o600); err != nil {
				t.Fatal(err)
			}

			req := module.PlaceAdd{Name: "Workspace", Path: root}
			if tc.remote {
				req.Host = "devbox"
			}
			pl, err := st.Add(ctx, req)
			if err != nil {
				t.Fatalf("Add: %v", err)
			}

			// Mkdir + WriteFile (create) + WriteFile (CreateOnly conflict) + replace.
			if mkErr := st.Mkdir(ctx, pl.ID, "notes"); mkErr != nil {
				t.Fatalf("Mkdir: %v", mkErr)
			}
			created, err := st.WriteFile(ctx, pl.ID, "notes/hello.md", []byte("# Hello\nAlpha line\nBeta line\n"), module.PlaceWriteOptions{CreateOnly: true})
			if err != nil || !created {
				t.Fatalf("WriteFile create: created=%v err=%v", created, err)
			}
			if _, dupErr := st.WriteFile(ctx, pl.ID, "notes/hello.md", []byte("dup"), module.PlaceWriteOptions{CreateOnly: true}); !errors.Is(dupErr, module.ErrPlaceExists) {
				t.Fatalf("expected ErrPlaceExists, got %v", dupErr)
			}
			created, err = st.WriteFile(ctx, pl.ID, "notes/hello.md", []byte("# Hello\nAlpha line\nGamma line\n"), module.PlaceWriteOptions{})
			if err != nil || created {
				t.Fatalf("WriteFile replace: created=%v err=%v", created, err)
			}

			// Stat + ReadFile + truncation.
			info, err := st.Stat(ctx, pl.ID, "notes/hello.md")
			if err != nil || info.Dir || info.Size == 0 {
				t.Fatalf("Stat: %+v err=%v", info, err)
			}
			data, trunc, err := st.ReadFile(ctx, pl.ID, "notes/hello.md", module.PlaceReadOptions{MaxBytes: 10})
			if err != nil || !trunc || string(data) != "# Hello\nAl" {
				t.Fatalf("ReadFile truncated: %q trunc=%v err=%v", string(data), trunc, err)
			}
			data, trunc, err = st.ReadFile(ctx, pl.ID, "notes/hello.md", module.PlaceReadOptions{})
			if err != nil || trunc || !strings.Contains(string(data), "Gamma line") {
				t.Fatalf("ReadFile full: %q trunc=%v err=%v", string(data), trunc, err)
			}

			// Sensitive files refused and hidden from ReadDir.
			if wErr := os.WriteFile(filepath.Join(root, ".env"), []byte("KEY=val"), 0o600); wErr != nil {
				t.Fatal(wErr)
			}
			if wErr := os.WriteFile(filepath.Join(root, ".env.example"), []byte("KEY="), 0o600); wErr != nil {
				t.Fatal(wErr)
			}
			if _, _, sensErr := st.ReadFile(ctx, pl.ID, ".env", module.PlaceReadOptions{}); !errors.Is(sensErr, module.ErrPlaceSensitive) {
				t.Fatalf("expected ErrPlaceSensitive for .env, got %v", sensErr)
			}
			if _, _, exErr := st.ReadFile(ctx, pl.ID, ".env.example", module.PlaceReadOptions{}); exErr != nil {
				t.Fatalf("expected .env.example readable, got %v", exErr)
			}

			// Symlink escape refused.
			if symErr := os.Symlink(filepath.Join(outside, "escape.txt"), filepath.Join(root, "link.txt")); symErr != nil {
				t.Fatal(symErr)
			}
			if _, _, outErr := st.ReadFile(ctx, pl.ID, "link.txt", module.PlaceReadOptions{}); !errors.Is(outErr, module.ErrPlaceOutside) {
				t.Fatalf("expected ErrPlaceOutside for symlink escape, got %v", outErr)
			}
			if _, _, travErr := st.ReadFile(ctx, pl.ID, "../escape.txt", module.PlaceReadOptions{}); !errors.Is(travErr, module.ErrPlaceOutside) {
				t.Fatalf("expected ErrPlaceOutside for traversal, got %v", travErr)
			}

			// ReadDir hides dotfiles by default and filters sensitive files even with showHidden.
			entries, err := st.ReadDir(ctx, pl.ID, "", false)
			if err != nil {
				t.Fatalf("ReadDir(hidden=false): %v", err)
			}
			if len(entries) == 0 || entries[0].Name != "notes" || !entries[0].Dir {
				t.Fatalf("expected notes dir first, got %+v", entries)
			}
			entriesHidden, err := st.ReadDir(ctx, pl.ID, "", true)
			if err != nil {
				t.Fatalf("ReadDir(hidden=true): %v", err)
			}
			for _, e := range entriesHidden {
				if e.Name == ".env" {
					t.Fatalf(".env should never appear in ReadDir: %+v", entriesHidden)
				}
			}

			// Grep finds Gamma line, ignores .env.
			gres, err := st.Grep(ctx, pl.ID, "", module.PlaceGrepOptions{Query: "gamma", CaseInsensitive: true, Glob: "*.md"})
			if err != nil {
				t.Fatalf("Grep: %v", err)
			}
			if len(gres.Matches) != 1 || gres.Matches[0].Path != "notes/hello.md" || gres.Matches[0].Line != 3 {
				t.Fatalf("unexpected grep matches: %+v", gres.Matches)
			}

			// Rename + Delete non-empty dir refusal + Delete file + Delete empty dir.
			if err := st.Rename(ctx, pl.ID, "notes/hello.md", "notes/renamed.md"); err != nil {
				t.Fatalf("Rename: %v", err)
			}
			if err := st.Delete(ctx, pl.ID, "notes"); !errors.Is(err, module.ErrPlaceNotEmpty) {
				t.Fatalf("expected ErrPlaceNotEmpty, got %v", err)
			}
			if err := st.Delete(ctx, pl.ID, "notes/renamed.md"); err != nil {
				t.Fatalf("Delete file: %v", err)
			}
			if err := st.Delete(ctx, pl.ID, "notes"); err != nil {
				t.Fatalf("Delete empty dir: %v", err)
			}
		})
	}
}

func TestSSHArgsEnablesControlMaster(t *testing.T) {
	args := sshArgs("devbox", []string{"sh", "-c", "echo hi"})
	joined := strings.Join(args, " ")
	if !strings.Contains(joined, "ControlMaster=auto") || !strings.Contains(joined, "ControlPersist=60") || !strings.Contains(joined, "ControlPath=") {
		t.Fatalf("expected SSH multiplexing options in sshArgs, got: %v", args)
	}
}

type countingRunner struct {
	inner Runner
	calls int
}

func (c *countingRunner) Run(ctx context.Context, host string, argv []string, stdin []byte, limit int) (RunResult, error) {
	c.calls++
	return c.inner.Run(ctx, host, argv, stdin, limit)
}

func TestRemoteReadDirUsesSingleInvocation(t *testing.T) {
	ctx := context.Background()
	st, _ := openTestStore(t)
	cr := &countingRunner{inner: localShRunner{}}
	st.SetRunner(cr)

	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.md"), []byte("# A\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	pl, err := st.Add(ctx, module.PlaceAdd{Name: "Remote", Host: "devbox", Path: root})
	if err != nil {
		t.Fatal(err)
	}
	entries, err := st.ReadDir(ctx, pl.ID, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name != "a.md" {
		t.Fatalf("unexpected entries: %+v", entries)
	}
	if cr.calls != 1 {
		t.Fatalf("expected ReadDir to use 1 remote invocation, got %d", cr.calls)
	}
}
