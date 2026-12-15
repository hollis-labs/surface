package core

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/hollis-labs/surface/module"
)

type placesProbeModule struct {
	module.Base
	places module.Places
}

func (m *placesProbeModule) Manifest() module.Manifest {
	return module.Manifest{
		ID:    "placesprobe",
		Title: "Places Probe",
		Tools: []module.Tool{{
			Name:  "placesprobe_write_and_read",
			Level: module.LevelWrite,
			Run: func(ctx context.Context, h module.Host, in json.RawMessage) (any, error) {
				pl, ok := module.PlacesOf(h)
				if !ok {
					return nil, module.ErrPlaceNotFound
				}
				var args struct {
					Place string `json:"place"`
					Path  string `json:"path"`
					Text  string `json:"text"`
				}
				if err := json.Unmarshal(in, &args); err != nil {
					return nil, err
				}
				if _, err := pl.WriteFile(ctx, args.Place, args.Path, []byte(args.Text), module.PlaceWriteOptions{}); err != nil {
					return nil, err
				}
				raw, _, err := pl.ReadFile(ctx, args.Place, args.Path, module.PlaceReadOptions{})
				if err != nil {
					return nil, err
				}
				return map[string]string{"text": string(raw)}, nil
			},
		}},
	}
}

func (m *placesProbeModule) Start(_ context.Context, h module.Host) error {
	pl, ok := module.PlacesOf(h)
	if !ok {
		return module.ErrPlaceNotFound
	}
	m.places = pl
	return nil
}

func TestCorePlacesAPIAndModuleAccess(t *testing.T) {
	t.Setenv("SURFACE_AGENT_CONFIG", filepath.Join(t.TempDir(), "absent.json"))
	ctx := context.Background()
	probe := &placesProbeModule{}
	app, err := newApp(ctx, Options{
		Name:    "placestest",
		Title:   "Places Test",
		DataDir: t.TempDir(),
		Modules: []string{"placesprobe"},
	}, func(name string) module.Module {
		if name == "placesprobe" {
			return probe
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Start(ctx); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(func() {
		srv.Close()
		_ = app.Stop(context.Background())
	})

	dir := t.TempDir()
	var created module.Place
	code := do(t, srv, http.MethodPost, "/api/places", `{"name":"Notes","path":`+mustJSONString(t, dir)+`}`, &created)
	if code != http.StatusOK || created.ID != "notes" || created.Remote {
		t.Fatalf("POST /api/places = %d, place=%+v", code, created)
	}

	var remote module.Place
	code = do(t, srv, http.MethodPost, "/api/places", `{"name":"Remote Notes","host":"devbox","path":"/srv/notes"}`, &remote)
	if code != http.StatusOK || !remote.Remote || remote.Host != "devbox" {
		t.Fatalf("POST /api/places (remote) = %d, place=%+v", code, remote)
	}

	var list []module.Place
	code = do(t, srv, http.MethodGet, "/api/places", "", &list)
	if code != http.StatusOK || len(list) != 2 {
		t.Fatalf("GET /api/places = %d, list=%+v", code, list)
	}

	// Verify module reaches the core Places service through module.PlacesOf(h).
	var toolOut struct {
		Result string `json:"result"`
	}
	code = do(t, srv, http.MethodPost, "/api/tools/placesprobe_write_and_read",
		`{"place":"notes","path":"hello.md","text":"shared across modules"}`, &toolOut)
	if code != http.StatusOK || !strings.Contains(toolOut.Result, "shared across modules") {
		t.Fatalf("POST /api/tools/placesprobe_write_and_read = %d, out=%+v", code, toolOut)
	}

	// Delete remote place via HTTP API.
	code = do(t, srv, http.MethodDelete, "/api/places/"+remote.ID, "", nil)
	if code != http.StatusOK {
		t.Fatalf("DELETE /api/places/%s = %d", remote.ID, code)
	}
	list = nil
	code = do(t, srv, http.MethodGet, "/api/places", "", &list)
	if code != http.StatusOK || len(list) != 1 || list[0].ID != "notes" {
		t.Fatalf("GET /api/places after delete = %d, list=%+v", code, list)
	}
}

func mustJSONString(t *testing.T, s string) string {
	t.Helper()
	b, err := json.Marshal(s)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}
