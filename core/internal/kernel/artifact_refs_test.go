package kernel

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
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
	for k, v := range map[string]string{"surface.artifacts_url": srv.URL + "/", "surface.preview_domain": "previews.example"} {
		if err = a.cfg.Set(ctx, k, v); err != nil {
			t.Fatal(err)
		}
	}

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
}
