package core

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/hollis-labs/surface/core/internal/storage"
)

// pinApp is a Nanite app on the fake model with one conversation attached: the embedded
// agent's, or a local seat's.
type pinApp struct {
	*lateApp
	model *fakeModel
	data  string
}

func openPinApp(t *testing.T, seat bool) *pinApp {
	t.Helper()
	model := newFakeModel(t)
	naniteConfig(t, model.srv.URL)
	if seat {
		seats := t.TempDir()
		dir := filepath.Join(seats, "researcher")
		if err := os.MkdirAll(dir, 0o750); err != nil {
			t.Fatal(err)
		}
		for _, f := range []string{"agent.md", "host.yaml"} {
			b, err := os.ReadFile(filepath.Join("internal", "agent", "seat", f)) //nolint:gosec // fixed test inputs
			if err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(dir, f), []byte(strings.ReplaceAll(string(b), "{{app}}", "researcher")), 0o600); err != nil { //nolint:gosec // test files in a temp dir
				t.Fatal(err)
			}
		}
		t.Setenv("SURFACE_SEATS_DIR", seats)
	}
	data := t.TempDir()
	app, err := New(t.Context(), Options{Name: "pinapp", Title: "Pins", DataDir: data, Modules: []string{"contextfixture"}})
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(func() { srv.CloseClientConnections(); srv.Close(); _ = app.Stop(context.Background()) })
	var conv struct {
		ID string `json:"conversation_id"`
	}
	if seat {
		do(t, srv, "POST", "/api/agent/seats/researcher/sessions", "", &conv)
	} else {
		do(t, srv, "POST", "/api/agent/agents/pinapp/conversation", "{}", &conv)
	}
	var att struct {
		ID string `json:"attachment_id"`
	}
	do(t, srv, "POST", "/api/agent/conversations/"+conv.ID+"/attachments", `{"role":"controller","stream":"committed"}`, &att)
	if conv.ID == "" || att.ID == "" {
		t.Fatalf("conversation %q attachment %q", conv.ID, att.ID)
	}
	return &pinApp{lateApp: &lateApp{t: t, srv: srv, conv: conv.ID, att: att.ID}, model: model, data: data}
}

// ownerDo is do from the app's own page: the owner.
func ownerDo(t *testing.T, srv *httptest.Server, method, path, body string, into any) int {
	t.Helper()
	req, err := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", srv.URL)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ := io.ReadAll(resp.Body)
	if into != nil {
		if err := json.Unmarshal(raw, into); err != nil {
			t.Fatalf("%s %s: %v in %s", method, path, err, raw)
		}
	}
	return resp.StatusCode
}

// pinContext saves a context and pins it to the app's conversation.
func (a *pinApp) pinContext(name, context string) {
	t := a.t
	t.Helper()
	if code := do(t, a.srv, "PUT", "/api/agent/contexts/"+name, `{"context":`+context+`,"revision":"","reason":"test"}`, nil); code != 200 {
		t.Fatalf("save context: %d", code)
	}
	if code := ownerDo(t, a.srv, "POST", "/api/agent/contexts/pin", `{"context":"`+name+`","scope":{"kind":"conversation","id":"`+a.conv+`"}}`, nil); code != 200 {
		t.Fatalf("pin: %d", code)
	}
}

func (a *pinApp) send(text string) (int, map[string]any) {
	var out map[string]any
	code := do(a.t, a.srv, "POST", "/api/agent/conversations/"+a.conv+"/turns", `{"attachment":"`+a.att+`","text":"`+text+`"}`, &out)
	return code, out
}

// offered says whether a model request offered a tool.
func offered(request, tool string) bool { return strings.Contains(request, `"name":"`+tool+`"`) }

// Under a pinned context whose tools_only leaves fixture_capture out, the model is not
// offered it, its call is denied by Nanite, and an allowed tool still runs.
func checkPinnedAllowlist(t *testing.T, a *pinApp) {
	t.Helper()
	a.pinContext("lookup", `{"tools_only":["fixture_list"]}`)
	a.model.script("fixture_capture", "fixture_list")
	if code, out := a.send("keep this"); code != 202 {
		t.Fatalf("turn: %d %v", code, out)
	}
	a.partsUntil("Answer 3.")
	first := a.model.request(1)
	if offered(first, "fixture_capture") || offered(first, "desk_windows") {
		t.Fatal("a tool outside the allowlist was offered")
	}
	if !offered(first, "fixture_list") || !offered(first, "card_ask") {
		t.Fatal("the allowlist or the floor was not offered")
	}
	if !strings.Contains(a.model.request(2), "tool fixture_capture is not available in context lookup@") {
		t.Fatalf("the call outside the allowlist was not denied: %s", a.model.request(2))
	}
	third := a.model.request(3)
	if strings.Contains(third, "fixture_list is not available") || !strings.Contains(third, `"tool_use_id":"toolu_2"`) {
		t.Fatalf("the allowed tool did not run: %s", third)
	}
}

func TestPinnedContextLimitsTheAppAgentsTools(t *testing.T) {
	checkPinnedAllowlist(t, openPinApp(t, false))
}

func TestPinnedContextLimitsALocalSeatsTools(t *testing.T) {
	checkPinnedAllowlist(t, openPinApp(t, true))
}

// No pin, or a pinned context without tools_only: nothing is restricted.
func TestNoToolRestrictionWithoutARestrictingPin(t *testing.T) {
	a := openPinApp(t, false)
	if code, out := a.send("first"); code != 202 {
		t.Fatalf("turn: %d %v", code, out)
	}
	a.partsUntil("Answer 1.")
	a.waitIdle()
	a.pinContext("advisory", `{"tools":["fixture_list"],"instructions":"Be brief."}`)
	if code, out := a.send("second"); code != 202 {
		t.Fatalf("turn: %d %v", code, out)
	}
	a.partsUntil("Answer 2.")
	for i := 1; i <= 2; i++ {
		if r := a.model.request(i); !offered(r, "fixture_capture") || !offered(r, "fixture_list") {
			t.Fatalf("request %d was restricted", i)
		}
	}
}

// A restricting pin whose policy cannot be confirmed refuses the turn: the owner gets
// context_not_applied and the model gets nothing.
func TestUnconfirmedToolRestrictionRefusesTheTurn(t *testing.T) {
	exec := func(a *pinApp, query string) {
		db, err := storage.Open(context.Background(), filepath.Join(a.data, "surface.db"))
		if err != nil {
			a.t.Fatal(err)
		}
		defer func() { _ = db.Close() }()
		if _, err = db.ExecContext(context.Background(), query); err != nil {
			a.t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		name, context, query, shown string
	}{
		{"pin store unreadable", `{"tools_only":["fixture_list"]}`, `DROP TABLE agent_context_pins`, "pinned to this conversation"},
		{"context unreadable", `{"tools_only":["fixture_list"]}`, `UPDATE agent_contexts SET body = '{'`, "lookup"},
		{"pinned context deleted", `{"tools_only":["fixture_list"]}`, `DELETE FROM agent_contexts`, "lookup"},
		// The store keeps names without glob characters; Nanite also refuses brackets.
		{"policy invalid", `{"tools_only":["fixture_list]"]}`, ``, "lookup"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := openPinApp(t, false)
			a.pinContext("lookup", tc.context)
			if tc.query != "" {
				exec(a, tc.query)
			}
			code, out := a.send("anything")
			if code != http.StatusUnprocessableEntity || out["code"] != "context_not_applied" ||
				out["message"] != "The tool restriction for context "+tc.shown+" could not be applied. Nothing was sent to the agent." {
				t.Fatalf("turn: %d %v", code, out)
			}
			if n := a.model.count(); n != 0 {
				t.Fatalf("the model got %d requests", n)
			}
		})
	}
}

// The pin API is the owner's; a pin survives a restart; a pinned context is not
// deleted without force.
func TestContextPinAPI(t *testing.T) {
	model := newFakeModel(t)
	naniteConfig(t, model.srv.URL)
	t.Setenv("SURFACE_AGENT_RUNNER", "scripted")
	t.Setenv("SURFACE_AGENT_SCRIPT_DELAY", "0s")
	data := t.TempDir()
	// A module is one value per process, so the app is stopped before it is opened again: two
	// running apps would share the fixture.notes module's fields (a data race under -race).
	stop := func() {}
	open := func() *httptest.Server {
		stop()
		app, err := New(t.Context(), Options{Name: "pinapi", Title: "Pins", DataDir: data, Modules: []string{"contextfixture"}})
		if err != nil {
			t.Fatal(err)
		}
		if err = app.Start(t.Context()); err != nil {
			t.Fatal(err)
		}
		srv := httptest.NewServer(app.Handler())
		var once sync.Once
		stop = func() {
			once.Do(func() { srv.CloseClientConnections(); srv.Close(); _ = app.Stop(context.Background()) })
		}
		t.Cleanup(stop)
		return srv
	}
	srv := open()
	var conv struct {
		ID string `json:"conversation_id"`
	}
	do(t, srv, "POST", "/api/agent/agents/pinapi/conversation", "{}", &conv)
	var saved struct {
		Revision string `json:"revision"`
	}
	if code := do(t, srv, "PUT", "/api/agent/contexts/lookup", `{"context":{"tools_only":["fixture_list"]},"revision":"","reason":"test"}`, &saved); code != 200 {
		t.Fatalf("save: %d", code)
	}
	pin := `{"context":"lookup","scope":{"kind":"conversation","id":"` + conv.ID + `"}}`
	if code := do(t, srv, "POST", "/api/agent/contexts/pin", pin, nil); code != http.StatusForbidden {
		t.Fatalf("a client from outside pinned: %d", code)
	}
	if code := ownerDo(t, srv, "POST", "/api/agent/contexts/pin", `{"context":"nothing","scope":{"kind":"conversation","id":"`+conv.ID+`"}}`, nil); code != 404 {
		t.Fatalf("pinned a missing context: %d", code)
	}
	var p struct {
		ID       string `json:"id"`
		Context  string `json:"context"`
		Scope    struct{ Kind, ID string }
		Lifetime struct{ Kind string }
		Origin   string `json:"origin"`
		Created  string `json:"created_at"`
	}
	if code := ownerDo(t, srv, "POST", "/api/agent/contexts/pin", pin, &p); code != 200 || p.ID == "" || p.Context != "lookup" ||
		p.Scope.Kind != "conversation" || p.Scope.ID != conv.ID || p.Lifetime.Kind != "until-unpinned" || p.Origin != "owner" || p.Created == "" {
		t.Fatalf("pin: %d %+v", code, p)
	}

	srv = open()
	type active struct {
		Pins []struct {
			ID string `json:"id"`
		} `json:"pins"`
		Policy struct {
			Restricted bool     `json:"restricted"`
			Allow      []string `json:"allow"`
		} `json:"tool_policy"`
	}
	var got active
	if code := do(t, srv, "GET", "/api/agent/contexts/active?scope=conversation:"+conv.ID, "", nil); code != http.StatusForbidden {
		t.Fatalf("a client from outside read: %d", code)
	}
	if code := ownerDo(t, srv, "GET", "/api/agent/contexts/active?scope=conversation:"+conv.ID, "", &got); code != 200 ||
		len(got.Pins) != 1 || got.Pins[0].ID != p.ID || !got.Policy.Restricted || len(got.Policy.Allow) != 1 || got.Policy.Allow[0] != "fixture_list" {
		t.Fatalf("after restart: %d %+v", code, got)
	}

	var refusal map[string]string
	del := `{"revision":"` + saved.Revision + `","reason":"remove"}`
	if code := ownerDo(t, srv, "DELETE", "/api/agent/contexts/lookup", del, &refusal); code != 409 || refusal["code"] != "context_pinned" {
		t.Fatalf("deleted a pinned context: %d %v", code, refusal)
	}
	if code := do(t, srv, "DELETE", "/api/agent/contexts/pin/"+p.ID, "", nil); code != http.StatusForbidden {
		t.Fatalf("a client from outside unpinned: %d", code)
	}
	if code := ownerDo(t, srv, "DELETE", "/api/agent/contexts/pin/"+p.ID, "", nil); code != 204 {
		t.Fatalf("unpin: %d", code)
	}
	got = active{}
	if code := ownerDo(t, srv, "GET", "/api/agent/contexts/active?scope=conversation:"+conv.ID, "", &got); code != 200 || len(got.Pins) != 0 || got.Policy.Restricted {
		t.Fatalf("after unpin: %d %+v", code, got)
	}
	// Force deletes the context and its pins together.
	if code := ownerDo(t, srv, "POST", "/api/agent/contexts/pin", pin, nil); code != 200 {
		t.Fatalf("pin again: %d", code)
	}
	if code := ownerDo(t, srv, "DELETE", "/api/agent/contexts/lookup", `{"revision":"`+saved.Revision+`","reason":"remove","force":true}`, nil); code != 204 {
		t.Fatalf("forced delete: %d", code)
	}
	got = active{}
	if code := ownerDo(t, srv, "GET", "/api/agent/contexts/active?scope=conversation:"+conv.ID, "", &got); code != 200 || len(got.Pins) != 0 {
		t.Fatalf("after forced delete: %d %+v", code, got)
	}
}
