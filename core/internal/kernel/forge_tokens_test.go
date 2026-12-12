package kernel

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// A private repository in each of several orgs resolves with that org's own token from
// surface.github_token_dir; an owner with no file there falls back to surface.github_token_file;
// an owner name that is not one never reads the directory.
func TestForgeTokenDirPicksTokenByRepoOwner(t *testing.T) {
	ctx := context.Background()
	var mu sync.Mutex
	got := map[string]string{} // owner -> Authorization
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(r.URL.Path, "/") // /repos/<owner>/<repo>/pulls/N
		owner := parts[2]
		auth := r.Header.Get("Authorization")
		mu.Lock()
		got[owner] = auth
		mu.Unlock()
		// Each org's repositories are private: only that org's token sees them.
		want := map[string]string{
			"org-a":     "Bearer tok-a",
			"org-b":     "Bearer tok-b",
			"Org-C":     "Bearer tok-c",
			"other-org": "Bearer tok-file",
		}[owner]
		if auth != want {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"number":1,"title":"private PR","state":"open"}`))
	}))
	defer srv.Close()

	dir := t.TempDir()
	tokens := filepath.Join(dir, "tokens")
	if err := os.Mkdir(tokens, 0o700); err != nil {
		t.Fatal(err)
	}
	for name, tok := range map[string]string{"org-a": "tok-a\n", "org-b": " tok-b ", "org-c": "tok-c", "org-bad": "two\nlines"} {
		if err := os.WriteFile(filepath.Join(tokens, name), []byte(tok), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	file := filepath.Join(dir, "gh.token")
	if err := os.WriteFile(file, []byte("tok-file\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	a, err := New(ctx, Options{Name: "forgetokens", Title: "Forge Tokens", DataDir: dir, Modules: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(ctx) })
	a.forge.api = srv.URL
	if err = a.cfg.Set(ctx, "surface.github_token_dir", tokens); err != nil {
		t.Fatal(err)
	}
	if err = a.cfg.Set(ctx, "surface.github_token_file", file); err != nil {
		t.Fatal(err)
	}

	ids := []string{
		"github:org-a/app#1",
		"github:org-b/app#1",
		"github:Org-C/app#1",     // GitHub owners are case-insensitive: org-c's file
		"github:other-org/app#1", // no file: the token file
	}
	prs, err := a.ResolveRefs(ctx, "forge.pr", ids)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range ids {
		if prs[id] == nil {
			t.Errorf("%s did not resolve with its owner's token (sent %q)", id, got[strings.Split(strings.TrimPrefix(id, "github:"), "/")[0]])
		}
	}

	// A file that is not one token is not sent: the fallback token is.
	if _, err = a.ResolveRefs(ctx, "forge.pr", []string{"github:org-bad/app#1"}); err != nil {
		t.Fatal(err)
	}
	if got["org-bad"] != "Bearer tok-file" {
		t.Errorf("org-bad sent %q, want the token file's", got["org-bad"])
	}

	// Without the directory, every owner gets the single file's token, as before.
	if err = a.cfg.Set(ctx, "surface.github_token_dir", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = a.ResolveRefs(ctx, "forge.pr", []string{"github:org-a/app#2"}); err != nil { // #2: #1's answer is cached
		t.Fatal(err)
	}
	if got["org-a"] != "Bearer tok-file" {
		t.Errorf("without the directory org-a sent %q, want the token file's", got["org-a"])
	}
}

// An owner name that could leave the directory never names a file in it.
func TestForgeTokenDirIgnoresNamesThatAreNotOwners(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "secret"), []byte("not-for-github"), 0o600); err != nil {
		t.Fatal(err)
	}
	tokens := filepath.Join(dir, "tokens")
	if err := os.Mkdir(tokens, 0o700); err != nil {
		t.Fatal(err)
	}
	a, err := New(context.Background(), Options{Name: "forgetokens2", Title: "T", DataDir: t.TempDir(), Modules: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(context.Background()) })
	if err = a.cfg.Set(context.Background(), "surface.github_token_dir", tokens); err != nil {
		t.Fatal(err)
	}
	for _, owner := range []string{"..", "../secret", ".", "a.b", "a_b", ""} {
		if tok, source := a.forge.token(owner); tok != "" || source != "none" {
			t.Errorf("token(%q) = %q from %s, want none", owner, tok, source)
		}
	}
}

// One org's rate-limited token does not stop previews of another org's repositories.
func TestForgeRateLimitIsPerToken(t *testing.T) {
	ctx := context.Background()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") == "Bearer tok-a" {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"number":1,"title":"ok","state":"open"}`))
	}))
	defer srv.Close()
	dir := t.TempDir()
	for name, tok := range map[string]string{"org-a": "tok-a", "org-b": "tok-b"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(tok), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	a, err := New(ctx, Options{Name: "forgetokens3", Title: "T", DataDir: t.TempDir(), Modules: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(ctx) })
	a.forge.api = srv.URL
	if err = a.cfg.Set(ctx, "surface.github_token_dir", dir); err != nil {
		t.Fatal(err)
	}
	if _, err = a.ResolveRefs(ctx, "forge.pr", []string{"github:org-a/app#1"}); err == nil {
		t.Fatal("org-a: want rate-limited")
	}
	prs, err := a.ResolveRefs(ctx, "forge.pr", []string{"github:org-b/app#1"})
	if err != nil || prs["github:org-b/app#1"] == nil {
		t.Fatalf("org-b after org-a's rate limit: %v %v", prs, err)
	}
}

// Which token a preview sends is the owner's to decide: the agent's settings_set refuses both.
func TestAgentCannotSetGitHubTokenSettings(t *testing.T) {
	ctx := context.Background()
	a := newTestAppWithRefs(t)
	set := findTool(t, a, "settings_set")
	for _, raw := range []string{
		`{"key":"surface.github_token_dir","value":"/srv/x"}`,
		`{"key":"surface.github_token_file","value":"/srv/x/token"}`,
	} {
		if _, err := set.Call(ctx, json.RawMessage(raw)); err == nil || !strings.Contains(err.Error(), "owner's to change") {
			t.Errorf("settings_set %s: %v, want refused", raw, err)
		}
	}
}
