package kernel

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// citeConfigFile writes a Cite config file and names it in the app's settings.
func citeConfigFile(t *testing.T, a *App, body string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "cite.yaml")
	if err := os.WriteFile(p, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := a.cfg.Set(context.Background(), "surface.cite_config_file", p); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestCiteConfigIsReadFromTheFileTheSettingNames(t *testing.T) {
	ctx := context.Background()
	a, err := New(ctx, Options{Name: "citeconf", Title: "Cite Config", DataDir: t.TempDir(), Modules: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(ctx) })
	if c := a.CiteConfig(); c.ArtifactsURL != "" || len(c.RepoShortcuts) != 0 {
		t.Fatalf("no setting, no config: %+v", c)
	}

	p := citeConfigFile(t, a, `
repo_shortcuts: [example-org/app, other-org/tool]
machines:
  store: [st]
  worker-2: []
artifacts_url: https://artifacts.example/
storage_machine: st
preview_domain: .preview.example.
`)
	c := a.CiteConfig()
	if len(c.RepoShortcuts) != 2 || c.ArtifactsURL != "https://artifacts.example" || c.PreviewDomain != "preview.example" || c.MachineSpec() != "store=st, worker-2" {
		t.Fatalf("config: %+v %q", c, c.MachineSpec())
	}
	if err := a.cfg.Set(ctx, "surface.this_machine", "st"); err != nil {
		t.Fatal(err)
	}
	h := &host{app: a}
	if h.Machines().This() != "store" {
		t.Fatalf("this machine from the file's aliases: %q", h.Machines().This())
	}
	if s := h.Artifacts(); s == nil || s.URL() != "https://artifacts.example" || s.Machine() != "store" {
		t.Fatalf("artifacts from the file: %+v", s)
	}

	// Edited: read again, no restart. JSON is YAML too.
	later := time.Now().Add(2 * time.Second)
	if err := os.WriteFile(p, []byte(`{"repo_shortcuts": ["example-org/app"], "artifacts_url": ""}`), 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(p, later, later)
	if c := a.CiteConfig(); len(c.RepoShortcuts) != 1 || c.ArtifactsURL != "" || h.Artifacts() != nil {
		t.Fatalf("after an edit: %+v", c)
	}

	// Missing or broken: empty, and the app goes on.
	if err := os.WriteFile(p, []byte("repo_shortcuts: [unclosed"), 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(p, later.Add(time.Second), later.Add(time.Second))
	if c := a.CiteConfig(); len(c.RepoShortcuts) != 0 {
		t.Fatalf("a broken file is read as empty: %+v", c)
	}
	if err := a.cfg.Set(ctx, "surface.cite_config_file", filepath.Join(t.TempDir(), "gone.yaml")); err != nil {
		t.Fatal(err)
	}
	if c := a.CiteConfig(); len(c.RepoShortcuts) != 0 || len(a.RefKinds(ctx)) == 0 {
		t.Fatalf("a missing file is read as empty: %+v", c)
	}
}
