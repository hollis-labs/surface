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
		case "/repos/hollis-labs/surface/pulls/41":
			_, _ = w.Write([]byte(`{
				"number": 41,
				"title": "feat(desk): icon top bar, closable window tabs",
				"body": "Round 1 manifold polish.",
				"state": "open",
				"draft": false,
				"merged": false,
				"updated_at": "2026-11-28T22:00:00Z",
				"html_url": "https://github.com/hollis-labs/surface/pull/41",
				"additions": 420,
				"deletions": 110,
				"changed_files": 20,
				"mergeable": true,
				"user": {"login": "chrispian"},
				"head": {"ref": "feat/top-bar-polish", "sha": "6f139f8"},
				"base": {"ref": "main"}
			}`))
		case "/repos/hollis-labs/surface/pulls/12":
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"message":"Not Found"}`))
		case "/repos/hollis-labs/surface/issues/12":
			_, _ = w.Write([]byte(`{
				"number": 12,
				"title": "Track keyboard focus in hidden bar",
				"body": "Follow-up issue body.",
				"state": "open",
				"updated_at": "2026-11-28T21:00:00Z",
				"html_url": "https://github.com/hollis-labs/surface/issues/12",
				"user": {"login": "chrispian"}
			}`))
		case "/repos/hollis-labs/surface/commits/8c99c71":
			_, _ = w.Write([]byte(`{
				"sha": "8c99c71abcdef1234567890",
				"html_url": "https://github.com/hollis-labs/surface/commit/8c99c71abcdef1234567890",
				"commit": {
					"message": "Seats: more Nanite agents in the app\n\nDetailed commit body.",
					"author": {"name": "Chrispian", "date": "2026-11-28T20:00:00Z"}
				},
				"author": {"login": "chrispian"},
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
	if err := a.cfg.Set(ctx, "surface.github_token_file", tokPath); err != nil {
		t.Fatal(err)
	}

	prs, err := a.ResolveRefs(ctx, "forge.pr", []string{
		"github:hollis-labs/surface#41",
		"github:hollis-labs/surface#12",
		"github:hollis-labs/surface#999",
	})
	if err != nil {
		t.Fatalf("ResolveRefs forge.pr: %v", err)
	}
	if gotAuth != "Bearer test-read-token" {
		t.Errorf("Authorization header = %q, want Bearer test-read-token", gotAuth)
	}
	pr41 := prs["github:hollis-labs/surface#41"]
	if pr41 == nil || pr41.Title != "feat(desk): icon top bar, closable window tabs" || pr41.Status == nil || pr41.Status.Label != "open" {
		t.Fatalf("pr41 = %+v", pr41)
	}
	iss12 := prs["github:hollis-labs/surface#12"]
	if iss12 == nil || iss12.Title != "Track keyboard focus in hidden bar" || iss12.URL != "https://github.com/hollis-labs/surface/issues/12" {
		t.Fatalf("iss12 fallback = %+v", iss12)
	}
	if prs["github:hollis-labs/surface#999"] != nil {
		t.Errorf("expected #999 to be nil (not found), got %+v", prs["github:hollis-labs/surface#999"])
	}

	commits, err := a.ResolveRefs(ctx, "forge.commit", []string{"github:hollis-labs/surface@8c99c71"})
	if err != nil {
		t.Fatalf("ResolveRefs forge.commit: %v", err)
	}
	co := commits["github:hollis-labs/surface@8c99c71"]
	if co == nil || co.Title != "Seats: more Nanite agents in the app" || co.Subtitle != "hollis-labs/surface@8c99c71" {
		t.Fatalf("commit = %+v", co)
	}
}
