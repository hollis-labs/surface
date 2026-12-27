package agent

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestTetherConfig(t *testing.T) {
	for _, c := range []TetherConfig{
		{URL: "file:///tmp/chat", Seat: "seat"},
		{URL: "http://localhost/chat/v1"},
		{Seat: "seat"},
		{URL: (&url.URL{Scheme: "http", Host: "localhost", Path: "/chat/v1", User: url.User("fixture")}).String(), Seat: "seat"},
		{URL: "http://localhost/chat/v1?secret=x", Seat: "seat"},
		{URL: "http://localhost/chat/v1", Seat: "../other"},
		{URL: "http://localhost/chat/v1", Seat: "seat", Consumer: "not a name"},
		{Consumer: "-leading"},
	} {
		if c.validate() == nil {
			t.Errorf("invalid config accepted: %+v", c)
		}
	}
	p := filepath.Join(t.TempDir(), "agent.json")
	if err := os.WriteFile(p, []byte(`{"tether":{"url":"http://localhost:9030/chat/v1","seat":"file-seat"}}`), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("SURFACE_AGENT_CONFIG", p)
	t.Setenv("SURFACE_TETHER_SEAT", "env-seat")
	t.Setenv("SURFACE_TETHER_URL", "http://127.0.0.1:9031/chat/v1/")
	t.Setenv("SURFACE_TETHER_KEY_FILE", "")
	t.Setenv("SURFACE_TETHER_CONSUMER", " example-app ")
	cfg, err := LoadConfig("test")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Tether.Seat != "env-seat" || cfg.Tether.URL != "http://127.0.0.1:9031/chat/v1" || cfg.Tether.Consumer != "example-app" {
		t.Fatalf("config: %+v", cfg.Tether)
	}
}

func TestTetherProxySendsTheAppsConsumer(t *testing.T) {
	type seen struct{ path, consumer, any string }
	var got []seen
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = append(got, seen{r.URL.Path, r.Header.Get(tetherConsumerHeader), r.Header.Get(tetherAnyConsumerHeader)})
		_, _ = w.Write([]byte(`{}`))
	}))
	defer upstream.Close()
	for _, consumer := range []string{"", "example-app"} {
		got = nil
		s := &Service{cfg: FileConfig{Tether: TetherConfig{URL: upstream.URL + "/chat/v1", Seat: "desk", Consumer: consumer}}}
		mux := http.NewServeMux()
		s.mountTether(mux)
		for _, rt := range []struct{ method, path string }{
			{"POST", "/agents/desk/conversation"},
			{"GET", "/conversations/c1"},
			{"GET", "/conversations/c1/events"},
			{"POST", "/conversations/c1/runs/r1/cancel"},
		} {
			r := httptest.NewRequest(rt.method, tetherPrefix+rt.path, strings.NewReader("{}"))
			// What a page may send: neither header reaches Tether as sent.
			r.Header.Set(tetherConsumerHeader, "other-app")
			r.Header.Set(tetherAnyConsumerHeader, "1")
			w := httptest.NewRecorder()
			mux.ServeHTTP(w, r)
			if w.Code != http.StatusOK {
				t.Fatalf("%s %s: %d %s", rt.method, rt.path, w.Code, w.Body)
			}
		}
		if len(got) != 4 {
			t.Fatalf("upstream saw %v", got)
		}
		for _, g := range got {
			if g.consumer != consumer || g.any != "" || !strings.HasPrefix(g.path, "/chat/v1/") {
				t.Errorf("consumer %q: %+v", consumer, g)
			}
		}
	}
}
