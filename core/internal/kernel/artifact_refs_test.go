package kernel

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/hollis-labs/surface/module"
)

// A fake artifacts service: the resolve API (contract v1) and the previews list.
func fakeArtifactsService(t *testing.T) *httptest.Server {
	t.Helper()
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/resolve":
			ref := r.URL.Query().Get("ref")
			switch {
			case ref == "artifact:seat/designer/2026-11-30-report" || ref == srv.URL+"/a/seat/designer/2026-11-30-report/v1/index.md":
				_, _ = w.Write([]byte(`{"ref":"x","kind":"file","title":"Weekly report","name":"index.md","type":"text/markdown","size":20,
					"path":"/store/artifacts/seat/designer/2026-11-30-report/v1/index.md","url":"` + srv.URL + `/a/seat/designer/2026-11-30-report/v1/",
					"artifact":{"id":"seat/designer/2026-11-30-report","title":"Weekly report","version":1,"latest_version":2,"seat":"designer","file":""},
					"preview":{"kind":"text","lines":["# Weekly","","all good"],"start":1,"end":3,"total_lines":3}}`))
			case strings.HasPrefix(ref, "artifact:"):
				w.WriteHeader(http.StatusNotFound)
				_, _ = w.Write([]byte(`{"error":"no such artifact"}`))
			default:
				w.WriteHeader(http.StatusForbidden)
				_, _ = w.Write([]byte(`{"error":"not served"}`))
			}
		case "/api/previews":
			until := time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
			_, _ = w.Write([]byte(`{"previews":[{"name":"myapp","host":"devbox","port":5173,"seat":"designer","expires":"` + until + `","url":"https://myapp.previews.example/","expired":false},
				{"name":"old","host":"devbox","port":3000,"seat":"designer","expires":"2026-01-01T00:00:00Z","url":"https://old.previews.example/","expired":true}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestArtifactRefsResolveThroughTheService(t *testing.T) {
	ctx := context.Background()
	srv := fakeArtifactsService(t)
	a, err := New(ctx, Options{Name: "arttest", Title: "Artifacts Test", DataDir: t.TempDir(), Modules: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(ctx) })

	// Not configured: the kinds are not offered.
	for _, k := range a.RefKinds(ctx) {
		if strings.HasPrefix(k.Kind, "artifact") {
			t.Fatalf("offered before configured: %s", k.Kind)
		}
	}
	citeConfigFile(t, a, "artifacts_url: "+srv.URL+"/\npreview_domain: previews.example\n")

	id := "seat/designer/2026-11-30-report"
	url := srv.URL + "/a/seat/designer/2026-11-30-report/v1/index.md"
	got, err := a.ResolveRefs(ctx, "artifact", []string{id, url, "seat/designer/2026-11-30-gone", "https://elsewhere.example/a/x"})
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{id, url} {
		e := got[k]
		if e == nil || e.Title != "Weekly report" || e.Status == nil || e.Status.Label != "v1 of 2" || e.Description != "# Weekly\nall good" {
			t.Fatalf("%s: %+v", k, e)
		}
	}
	if got["seat/designer/2026-11-30-gone"] != nil {
		t.Fatal("a missing artifact resolved")
	}
	if e := got["https://elsewhere.example/a/x"]; e == nil || e.Unavailable == nil || e.Unavailable.Reason != "unsupported" {
		t.Fatalf("another service's URL: %+v", e)
	}
	rec, err := a.RecordRef(ctx, "artifact", id)
	if err != nil || !strings.HasPrefix(rec.Body, "# Weekly") {
		t.Fatalf("record: %v %q", err, rec.Body)
	}

	pv, err := a.ResolveRefs(ctx, "artifact.preview", []string{"myapp", "old", "never"})
	if err != nil {
		t.Fatal(err)
	}
	if e := pv["myapp"]; e == nil || e.Status.Label != "live" || e.URL != "https://myapp.previews.example/" {
		t.Fatalf("live preview: %+v", e)
	}
	if e := pv["old"]; e == nil || e.Status.Label != "expired" {
		t.Fatalf("expired preview: %+v", e)
	}
	if pv["never"] != nil {
		t.Fatal("an unregistered preview resolved")
	}

	// The page cited on a preview opens there; live or expired is still the preview's, by name,
	// and two pages of one preview are two references.
	pages, err := a.ResolveRefs(ctx, "artifact.preview", []string{"myapp/folio/?a=1#b", "myapp/docs/x.html", "old/folio/", "never/folio/"})
	if err != nil {
		t.Fatal(err)
	}
	if e := pages["myapp/folio/?a=1#b"]; e == nil || e.Status.Label != "live" || e.URL != "https://myapp.previews.example/folio/?a=1#b" || e.ChipLabel != "myapp.previews.example/folio/" {
		t.Fatalf("cited page: %+v", e)
	}
	if e := pages["myapp/docs/x.html"]; e == nil || e.URL != "https://myapp.previews.example/docs/x.html" {
		t.Fatalf("second page of one preview: %+v", e)
	}
	if e := pages["old/folio/"]; e == nil || e.Status.Label != "expired" || e.URL != "https://old.previews.example/folio/" {
		t.Fatalf("page of an expired preview: %+v", e)
	}
	if pages["never/folio/"] != nil {
		t.Fatal("a page of an unregistered preview resolved")
	}
	for _, bad := range []string{"myapp/a b", "myapp\\x", "My-App/x", "myapp/" + strings.Repeat("a", 1001)} {
		if previewRefRe.MatchString(bad) {
			t.Errorf("previewRefRe accepted %q", bad)
		}
	}
}

// Publishing sends the bytes with the seat token from the token file and where they came from.
func TestArtifactsPublishSendsTheSeatToken(t *testing.T) {
	ctx := context.Background()
	var got struct {
		auth, query string
		body        []byte
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.auth, got.query = r.Header.Get("Authorization"), r.URL.RawQuery
		got.body, _ = io.ReadAll(r.Body)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"id":"seat/desk/2026-11-30-report","version":1,"url":"https://artifacts.example/a/seat/desk/2026-11-30-report/v1/"}`))
	}))
	t.Cleanup(srv.Close)
	a, err := New(ctx, Options{Name: "pubtest", Title: "Publish Test", DataDir: t.TempDir(), Modules: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(ctx) })
	tokFile := filepath.Join(t.TempDir(), "artifacts.token")
	tok := "art1_desk_" + strings.Repeat("A", 43)
	if err = os.WriteFile(tokFile, []byte(tok+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	citeConfigFile(t, a, "artifacts_url: "+srv.URL+"\n")
	s := a.artifactsClient().service()
	if s.Seat() != "" {
		t.Fatal("a seat without a token file")
	}
	if _, err = s.Publish(ctx, module.Publish{Filename: "a.md", Slug: "a"}); err == nil {
		t.Fatal("published without a token")
	}
	if err = a.cfg.Set(ctx, "surface.artifacts_token_file", tokFile); err != nil {
		t.Fatal(err)
	}
	if s.Seat() != "desk" {
		t.Fatalf("seat: %q", s.Seat())
	}
	pub, err := s.Publish(ctx, module.Publish{Filename: "report.md", Slug: "report", SourceHost: "laptop", SourcePath: "/x/report.md", Body: []byte("# R")})
	if err != nil || pub.Version != 1 || !strings.HasPrefix(pub.URL, "https://") {
		t.Fatalf("publish: %v %+v", err, pub)
	}
	if got.auth != "Bearer "+tok || string(got.body) != "# R" || !strings.Contains(got.query, "source_host=laptop") || !strings.Contains(got.query, "filename=report.md") || !strings.Contains(got.query, "scope=seat") {
		t.Fatalf("request: %+v", got)
	}
}
