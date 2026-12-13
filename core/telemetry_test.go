package core

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	subboot "github.com/hollis-labs/substrate/boot"
	"github.com/hollis-labs/substrate/modules/telemetry"
)

// fakeCollector counts OTLP HTTP requests per path.
type fakeCollector struct {
	mu   sync.Mutex
	hits map[string]int
	srv  *httptest.Server
}

func newFakeCollector(t *testing.T) *fakeCollector {
	t.Helper()
	c := &fakeCollector{hits: map[string]int{}}
	c.srv = httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		c.mu.Lock()
		c.hits[r.URL.Path]++
		c.mu.Unlock()
	}))
	t.Cleanup(c.srv.Close)
	return c
}

func (c *fakeCollector) count(path string) int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.hits[path]
}

// TestTelemetrySettingsAreLiveInSettings boots Substrate's telemetry module (off), checks its
// settings are in Settings under Integrations, turns it on and points it at a collector
// through the settings API, and checks a request reaches the collector with no restart.
func TestTelemetrySettingsAreLiveInSettings(t *testing.T) {
	t.Setenv("HOLLIS_OTEL_ENABLED", "")
	t.Setenv("TELTEST_OTEL_ENABLED", "")
	t.Setenv("SURFACE_AGENT_CONFIG", filepath.Join(t.TempDir(), "absent.json"))
	col := newFakeCollector(t)
	ctx := context.Background()
	run, err := subboot.Start(ctx, "teltest", []string{"telemetry"}, `{"telemetry":{"runtime_metrics":false}}`)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = run.Stop(context.Background()) })
	tel := telemetry.From(run.App)
	if tel == nil || tel.Enabled() {
		t.Fatal("telemetry should be started and off")
	}

	app, err := New(ctx, Options{Name: "teltest", DataDir: t.TempDir(), Modules: []string{}, Telemetry: tel})
	if err != nil {
		t.Fatal(err)
	}
	if err = app.Start(ctx); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(func() {
		srv.Close()
		_ = app.Stop(context.Background())
	})

	var entries []map[string]any
	if code := do(t, srv, "GET", "/api/settings", "", &entries); code != 200 {
		t.Fatalf("settings: %d", code)
	}
	found := map[string]map[string]any{}
	for _, e := range entries {
		if e["scope"] == TelemetryScope {
			found[e["full_key"].(string)] = e
		}
	}
	for _, k := range []string{"telemetry.enabled", "telemetry.endpoint", "telemetry.environment", "telemetry.runtime_metrics"} {
		e, ok := found[k]
		if !ok {
			t.Fatalf("%s is not in Settings (have %v)", k, found)
		}
		if e["section"] != "Integrations" {
			t.Errorf("%s: section %v, want Integrations", k, e["section"])
		}
	}
	if found["telemetry.enabled"]["owner"] != true || found["telemetry.endpoint"]["owner"] != true {
		t.Error("enabled and endpoint must be owner-only")
	}

	if code := do(t, srv, "PUT", "/api/settings/telemetry.endpoint", `{"value":"http://bad:1"}`, nil); code < 400 {
		t.Fatalf("a scheme in the endpoint was accepted: %d", code)
	}
	endpoint := strings.TrimPrefix(col.srv.URL, "http://")
	if code := do(t, srv, "PUT", "/api/settings/telemetry.endpoint", `{"value":"`+endpoint+`"}`, nil); code != 200 {
		t.Fatalf("set endpoint: %d", code)
	}
	if code := do(t, srv, "PUT", "/api/settings/telemetry.enabled", `{"value":true}`, nil); code != 200 {
		t.Fatalf("set enabled: %d", code)
	}
	if !tel.Enabled() || tel.Config().Endpoint != endpoint {
		t.Fatalf("settings not applied live: enabled %v, %+v", tel.Enabled(), tel.Config())
	}
	if code := do(t, srv, "GET", "/api/version", "", nil); code != 200 {
		t.Fatalf("version: %d", code)
	}
	// Turning it off flushes what was recorded.
	if code := do(t, srv, "PUT", "/api/settings/telemetry.enabled", `{"value":false}`, nil); code != 200 {
		t.Fatalf("unset enabled: %d", code)
	}
	if tel.Enabled() {
		t.Fatal("telemetry still on after the setting went off")
	}
	if col.count("/v1/traces") == 0 || col.count("/v1/metrics") == 0 {
		t.Fatalf("collector saw %v", col.hits)
	}
}

func TestNoTelemetryDeclaresNoSettings(t *testing.T) {
	t.Setenv("SURFACE_AGENT_CONFIG", filepath.Join(t.TempDir(), "absent.json"))
	ctx := context.Background()
	app, err := New(ctx, Options{Name: "notel", DataDir: t.TempDir(), Modules: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	if err = app.Start(ctx); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(func() {
		srv.Close()
		_ = app.Stop(context.Background())
	})
	var entries []map[string]any
	do(t, srv, "GET", "/api/settings", "", &entries)
	for _, e := range entries {
		if e["scope"] == TelemetryScope {
			t.Fatalf("telemetry settings without the module: %v", e)
		}
	}
}

func TestTelemetryBootOrderStartsExportersOnce(t *testing.T) {
	keys := func(kvs []telemetryKV) string {
		var ks []string
		for _, kv := range kvs {
			ks = append(ks, kv.key)
		}
		return strings.Join(ks, ",")
	}
	for _, tc := range []struct {
		name   string
		stored map[string]any
		want   string
	}{
		{"enable last", map[string]any{"enabled": true, "endpoint": "c:4318", "environment": "prod", "runtime_metrics": true}, "endpoint,environment,runtime_metrics,enabled"},
		{"disable first", map[string]any{"enabled": false, "endpoint": "c:4318"}, "enabled,endpoint"},
		{"no enabled", map[string]any{"runtime_metrics": false, "endpoint": "c:4318"}, "endpoint,runtime_metrics"},
		{"nothing stored", map[string]any{}, ""},
	} {
		if got := keys(telemetryBootOrder(tc.stored)); got != tc.want {
			t.Errorf("%s: order %q, want %q", tc.name, got, tc.want)
		}
	}
}
