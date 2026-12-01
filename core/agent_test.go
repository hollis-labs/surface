package core

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/hollis-labs/surface/module"
)

// The agent's context follows the window in front, on the real kernel with synthetic contract fixtures:
// milestone 5, end to end over the app's own HTTP API.
func TestAgentContextFollowsFocus(t *testing.T) {
	t.Setenv("SURFACE_AGENT_CONFIG", filepath.Join(t.TempDir(), "absent.json"))
	ctx := context.Background()
	app, err := New(ctx, Options{Name: "coretest", Title: "Core test", DataDir: t.TempDir(),
		Modules: []string{"contextfixture"}})
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Start(ctx); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.Stop(context.Background()) })
	srv := httptest.NewServer(app.Handler())
	defer srv.Close()

	call := func(method, path, body string) (int, string) {
		t.Helper()
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(b)
	}
	type assembly struct {
		Slot      string   `json:"slot"`
		Why       string   `json:"why"`
		TopOfMind []string `json:"top_of_mind"`
		Layout    string   `json:"layout"`
		Mode      string   `json:"mode"`
		Block     string   `json:"block"`
	}
	context := func() assembly {
		t.Helper()
		code, body := call("GET", "/api/agent/context", "")
		if code != 200 {
			t.Fatalf("context: %d %s", code, body)
		}
		var a assembly
		if err := json.Unmarshal([]byte(body), &a); err != nil {
			t.Fatal(err)
		}
		return a
	}
	tool := func(name, input string) {
		t.Helper()
		if code, body := call("POST", "/api/tools/"+name, input); code != 200 {
			t.Fatalf("%s: %d %s", name, code, body)
		}
	}

	// Nothing open: the general slot.
	if a := context(); a.Slot != "general" {
		t.Fatalf("empty desk: %+v", a)
	}

	// A document in front: its slot, tools, and current contents reach the block.
	tool("fixture_write", `{"title":"Pitch","body":"Surface is the ADE framework.\n"}`)
	a := context()
	if a.Slot != "fixture.document" || !slices.Contains(a.TopOfMind, "fixture_edit") || !strings.Contains(a.Block, "Surface is the ADE framework.") {
		t.Fatalf("draft in front: %+v", a)
	}

	// Notes in front: everything changes with the focused view.
	tool("fixture_capture", `{"text":"call the printer"}`)
	tool("desk_open", `{"view":"fixture.notes"}`)
	a = context()
	if a.Slot != "fixture.notes" || slices.Contains(a.TopOfMind, "fixture_edit") || !strings.Contains(a.Block, "call the printer") {
		t.Fatalf("notes in front: %+v", a)
	}

	// A setup slot puts the agent's own reflex tools top of mind.
	tool("desk_open", `{"view":"fixture.setup"}`)
	if a = context(); a.Slot != "fixture.setup" || !slices.Contains(a.TopOfMind, "agent_reflex_put") {
		t.Fatalf("setup in front: %+v", a)
	}

	// A named arrangement with a setup: the layout's instructions and mode reach the block.
	tool("desk_arrange", `{"name":"writing","windows":[{"view":"fixture.document","focus":true}],"setup":{"mode":"writing"}}`)
	tool("desk_layout_save", `{"name":"writing","setup":{"mode":"writing","instructions":"Keep the owner's voice."}}`)
	a = context()
	if a.Layout != "writing" || a.Mode != "writing" || !strings.Contains(a.Block, "For this layout: Keep the owner's voice.") {
		t.Fatalf("layout setup: %+v", a)
	}

	// No model configured: a message is refused with where to configure one.
	if code, body := call("POST", "/api/agent/turns", `{"text":"hi"}`); code != 503 || !strings.Contains(body, "absent.json") {
		t.Fatalf("turn without a model: %d %s", code, body)
	}
}

// A document, a capture list, and a setup slot exercise the core's routing and knowledge
// assembly without importing an optional module. State changes only through bound tools.
type contextFixture struct {
	module.Base
	mu              sync.Mutex
	document, notes string
}

func init() { module.Register(&contextFixture{}) }
func (m *contextFixture) Start(context.Context, module.Host) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.document, m.notes = "", ""
	return nil
}
func (m *contextFixture) Manifest() module.Manifest {
	read := func(document bool) string {
		m.mu.Lock()
		defer m.mu.Unlock()
		if document {
			return m.document
		}
		return m.notes
	}
	write := func(document bool) func(context.Context, module.Host, json.RawMessage) (any, error) {
		return func(ctx context.Context, h module.Host, input json.RawMessage) (any, error) {
			var value struct{ Body, Text string }
			if err := json.Unmarshal(input, &value); err != nil {
				return nil, err
			}
			m.mu.Lock()
			if document {
				m.document = value.Body
			} else {
				m.notes = value.Text
			}
			m.mu.Unlock()
			h.Events().Publish("contextfixture.changed", nil)
			if document {
				return h.Desk().Open(ctx, "fixture.document", module.OpenOptions{})
			}
			return value, nil
		}
	}
	schema := json.RawMessage(`{"type":"object","properties":{"body":{"type":"string"},"text":{"type":"string"}}}`)
	return module.Manifest{ID: "contextfixture", Title: "Context fixture",
		Views: []module.View{
			{ID: "fixture.document", Title: "Document", Render: module.Component("fixture/document"), Describe: func(_ context.Context, _ module.Host, _ module.Window) (module.WindowContext, error) {
				return module.WindowContext{Kind: "document", Ref: "fixture:document", Extra: map[string]any{"body": read(true)}}, nil
			}},
			{ID: "fixture.notes", Title: "Notes", Render: module.Component("fixture/notes")},
			{ID: "fixture.setup", Title: "Setup", Render: module.Component("fixture/setup")},
		},
		Tools: []module.Tool{
			{Name: "fixture_write", Description: "Write document", Input: schema, Level: module.LevelWrite, Run: write(true)},
			{Name: "fixture_edit", Description: "Edit document", Input: schema, Level: module.LevelWrite, Run: write(true)},
			{Name: "fixture_capture", Description: "Capture note", Input: schema, Level: module.LevelWrite, Run: write(false)},
			{Name: "fixture_list", Description: "Read notes", Input: json.RawMessage(`{"type":"object"}`), Level: module.LevelRead, Run: func(context.Context, module.Host, json.RawMessage) (any, error) { return read(false), nil }},
		},
		Slots: []module.Slot{
			{Name: "fixture.document", Views: []string{"fixture.document"}, Tools: []string{"fixture_edit"}, Knowledge: func(_ context.Context, _ module.Host, s module.Situation) (string, error) {
				if s.Focused == nil || s.Focused.Ref != "fixture:document" {
					return "", nil
				}
				body, _ := s.Focused.Extra["body"].(string)
				return body, nil
			}},
			{Name: "fixture.notes", Views: []string{"fixture.notes"}, Tools: []string{"fixture_list", "fixture_capture"}, Knowledge: func(context.Context, module.Host, module.Situation) (string, error) { return read(false), nil }},
			{Name: "fixture.setup", Views: []string{"fixture.setup"}, Tools: []string{"agent_reflex_put"}},
		},
	}
}
