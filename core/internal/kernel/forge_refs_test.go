package kernel

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestForgeRefsResolvePRIssueFallbackAndCommit(t *testing.T) {
	ctx := context.Background()
	var gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/repos/example-org/surface/pulls/41":
			_, _ = w.Write([]byte(`{
				"number": 41,
				"title": "feat(desk): icon top bar, closable window tabs",
				"body": "Round 1 manifold polish.",
				"state": "open",
				"draft": false,
				"merged": false,
				"updated_at": "2026-11-28T22:00:00Z",
				"html_url": "https://github.com/example-org/surface/pull/41",
				"additions": 420,
				"deletions": 110,
				"changed_files": 20,
				"mergeable": true,
				"user": {"login": "example-user"},
				"head": {"ref": "feat/top-bar-polish", "sha": "6f139f8"},
				"base": {"ref": "main"}
			}`))
		case "/repos/example-org/surface/pulls/12":
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"message":"Not Found"}`))
		case "/repos/example-org/surface/issues/12":
			_, _ = w.Write([]byte(`{
				"number": 12,
				"title": "Track keyboard focus in hidden bar",
				"body": "Follow-up issue body.",
				"state": "open",
				"updated_at": "2026-11-28T21:00:00Z",
				"html_url": "https://github.com/example-org/surface/issues/12",
				"user": {"login": "example-user"}
			}`))
		case "/repos/example-org/surface/commits/8c99c71":
			_, _ = w.Write([]byte(`{
				"sha": "8c99c71abcdef1234567890",
				"html_url": "https://github.com/example-org/surface/commit/8c99c71abcdef1234567890",
				"commit": {
					"message": "Seats: more Nanite agents in the app\n\nDetailed commit body.",
					"author": {"name": "Chrispian", "date": "2026-11-28T20:00:00Z"}
				},
				"author": {"login": "example-user"},
				"stats": {"additions": 74, "deletions": 28, "total": 102},
				"files": [{"filename": "a.go"}, {"filename": "b.go"}, {"filename": "c.go"}]
			}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	tokPath := filepath.Join(dir, "gh.token")
	if err := os.WriteFile(tokPath, []byte("test-read-token\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	a, err := New(ctx, Options{
		Name:    "forgetest",
		Title:   "Forge Test",
		DataDir: dir,
		Modules: []string{},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(ctx) })
	a.forge.api = srv.URL
	if err = a.cfg.Set(ctx, "surface.github_token_file", tokPath); err != nil {
		t.Fatal(err)
	}

	prs, err := a.ResolveRefs(ctx, "forge.pr", []string{
		"github:example-org/surface#41",
		"github:example-org/surface#12",
		"github:example-org/surface#999",
	})
	if err != nil {
		t.Fatalf("ResolveRefs forge.pr: %v", err)
	}
	if gotAuth != "Bearer test-read-token" {
		t.Errorf("Authorization header = %q, want Bearer test-read-token", gotAuth)
	}
	pr41 := prs["github:example-org/surface#41"]
	if pr41 == nil || pr41.Title != "feat(desk): icon top bar, closable window tabs" || pr41.Status == nil || pr41.Status.Label != "open" {
		t.Fatalf("pr41 = %+v", pr41)
	}
	iss12 := prs["github:example-org/surface#12"]
	if iss12 == nil || iss12.Title != "Track keyboard focus in hidden bar" || iss12.URL != "https://github.com/example-org/surface/issues/12" {
		t.Fatalf("iss12 fallback = %+v", iss12)
	}
	if prs["github:example-org/surface#999"] != nil {
		t.Errorf("expected #999 to be nil (not found), got %+v", prs["github:example-org/surface#999"])
	}

	commits, err := a.ResolveRefs(ctx, "forge.commit", []string{"github:example-org/surface@8c99c71"})
	if err != nil {
		t.Fatalf("ResolveRefs forge.commit: %v", err)
	}
	co := commits["github:example-org/surface@8c99c71"]
	if co == nil || co.Title != "Seats: more Nanite agents in the app" || co.Subtitle != "example-org/surface@8c99c71" {
		t.Fatalf("commit = %+v", co)
	}
}

// The page detects GitLab and Gitea references; they are answered as unsupported, with no call
// to GitHub, never as "not found".
func TestForgeRefsOnOtherForgesAreUnsupportedNotMissing(t *testing.T) {
	ctx := context.Background()
	called := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		called = true
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()
	a := &App{}
	a.forge = newForgeResolver(a)
	a.forge.api = srv.URL
	kinds := coreRefs(a)
	cases := map[string]string{
		"forge.pr":     "gitlab:example-org/example-repo#7",
		"forge.commit": "gitea:example-org/example-repo@abcdef1234",
	}
	for _, k := range kinds {
		id := cases[k.Kind]
		if !k.ID.MatchString(id) {
			t.Fatalf("%s: %s does not match", k.Kind, id)
		}
		got, err := k.Resolve(ctx, nil, []string{id})
		if err != nil {
			t.Fatal(err)
		}
		e, ok := got[id]
		if !ok || e.Unavailable == nil || e.Unavailable.Reason != "unsupported" {
			t.Fatalf("%s: %+v", k.Kind, got)
		}
	}
	if called {
		t.Fatal("asked GitHub about another forge")
	}
}
