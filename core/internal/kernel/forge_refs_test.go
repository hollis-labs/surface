package kernel

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/hollis-labs/surface/module"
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

// An agent (cite_resolve) or the API may name a pull request or commit as people write it, not
// only in the canonical form the page sends: each written form resolves the same entity, and the
// answer is keyed by the id as the caller wrote it.
func TestForgeRefsResolveWrittenForms(t *testing.T) {
	ctx := context.Background()
	var mu sync.Mutex
	hits := map[string]int{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		hits[r.URL.Path]++
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/repos/example/app/pulls/41":
			_, _ = w.Write([]byte(`{"number": 41, "title": "Add the widget", "state": "open",
				"html_url": "https://github.com/example/app/pull/41", "user": {"login": "example-user"}}`))
		case "/repos/example/app/commits/8c99c71abc":
			_, _ = w.Write([]byte(`{"sha": "8c99c71abcdef1234567890",
				"html_url": "https://github.com/example/app/commit/8c99c71abcdef1234567890",
				"commit": {"message": "Fix the widget", "author": {"name": "Example", "date": "2026-11-28T20:00:00Z"}}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	conf := filepath.Join(dir, "cite.yaml")
	if err := os.WriteFile(conf, []byte("repo_shortcuts: [example/app, a-org/lib, b-org/lib]\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	a, err := New(ctx, Options{Name: "forgeforms", Title: "Forge Forms", DataDir: dir, Modules: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(ctx) })
	a.forge.api = srv.URL
	if err = a.cfg.Set(ctx, "surface.cite_config_file", conf); err != nil {
		t.Fatal(err)
	}

	prForms := []string{
		"github:example/app#41",
		"example/app#41",
		"https://github.com/example/app/pull/41",
		"https://github.com/example/app/pull/41/files?w=1",
		"http://www.github.com/example/app/pull/41#discussion_r1",
		"app#41", // repo_shortcuts
	}
	// /api/open (OpenItem) takes the same written forms and opens the canonical id.
	var opened string
	for _, id := range append(prForms, "  example/app#41  ") {
		o, oerr := a.OpenItem(ctx, "forge.pr", id)
		if oerr != nil {
			t.Fatalf("OpenItem forge.pr %q: %v", id, oerr)
		}
		if opened == "" {
			opened = o.ID
		}
		if o.ID != opened || o.ID == id && id != opened {
			t.Errorf("OpenItem forge.pr %q opened %q, want the canonical %q", id, o.ID, opened)
		}
	}
	if opened == prForms[1] || opened == prForms[2] {
		t.Errorf("OpenItem kept a written form (%q), not the canonical id", opened)
	}
	prs, err := a.ResolveRefs(ctx, "forge.pr", append(prForms, "  example/app#41  "))
	if err != nil {
		t.Fatalf("ResolveRefs forge.pr: %v", err)
	}
	for _, id := range prForms {
		e := prs[id]
		if e == nil || e.Title != "Add the widget" || e.Subtitle != "example/app#41" {
			t.Errorf("forge.pr %q = %+v, want the pull request", id, e)
		}
	}
	if len(prs) != len(prForms) {
		t.Errorf("forge.pr answered %d ids, want %d (keyed by the id as written): %v", len(prs), len(prForms), keys(prs))
	}
	if n := hits["/repos/example/app/pulls/41"]; n != 1 {
		t.Errorf("GitHub was asked %d times for the one pull request, want 1", n)
	}

	commitForms := []string{
		"github:example/app@8c99c71abc",
		"example/app@8c99c71abc",
		"example/app@8C99C71ABC",
		"https://github.com/example/app/commit/8c99c71abc",
	}
	cos, err := a.ResolveRefs(ctx, "forge.commit", commitForms)
	if err != nil {
		t.Fatalf("ResolveRefs forge.commit: %v", err)
	}
	for _, id := range commitForms {
		if e := cos[id]; e == nil || e.Title != "Fix the widget" {
			t.Errorf("forge.commit %q = %+v, want the commit", id, e)
		}
	}

	// The record window reads a written form too.
	rec, err := a.RecordRef(ctx, "forge.pr", "https://github.com/example/app/pull/41")
	if err != nil || rec.Title != "Add the widget" {
		t.Errorf("RecordRef written URL = %+v, %v", rec, err)
	}

	// GitLab and Codeberg URLs map to their forge, which previews answer as elsewhere.
	other, err := a.ResolveRefs(ctx, "forge.pr", []string{
		"https://gitlab.com/example/app/-/merge_requests/7",
		"https://codeberg.org/example/app/pulls/7",
		"gitlab:example/app#7",
	})
	if err != nil {
		t.Fatal(err)
	}
	for id, e := range other {
		if e == nil || e.Unavailable == nil || !strings.Contains(e.Unavailable.Message, "GitHub only") {
			t.Errorf("forge.pr %q = %+v, want the other-forge answer", id, e)
		}
	}
	if len(other) != 3 {
		t.Errorf("other forges answered %v", keys(other))
	}

	// Still not understood: unsupported, saying how to write it, and GitHub is not asked.
	before := len(hits)
	cases := map[string][]string{
		"forge.pr": {
			"not a pull request",
			"lib#3",      // listed under two owners: ambiguous, not read
			"unlisted#3", // not in repo_shortcuts
			"https://github.com/example/app/issues/41",
			"https://example.com/example/app/pull/41",
		},
		"forge.commit": {"example/app@1234567", "example/app@xyz1234", "https://github.com/example/app/tree/main"},
	}
	want := map[string]string{"forge.pr": "Write it as github:owner/repo#N.", "forge.commit": "Write it as github:owner/repo@sha."}
	for kind, ids := range cases {
		got, err := a.ResolveRefs(ctx, kind, ids)
		if err != nil {
			t.Fatal(err)
		}
		for _, id := range ids {
			e := got[id]
			if e == nil || e.Unavailable == nil || e.Unavailable.Reason != module.RefUnsupported ||
				!strings.HasSuffix(e.Unavailable.Message, want[kind]) || e.Title != id {
				t.Errorf("%s %q = %+v, want unsupported with %q", kind, id, e, want[kind])
			}
		}
	}
	if len(hits) != before {
		t.Errorf("GitHub was asked about a form not understood: %v", hits)
	}
}

func keys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}
