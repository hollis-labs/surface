package core

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/hollis-labs/surface/module"
)

func TestNaniteModuleProfileContextArrivesWhole(t *testing.T) {
	testNaniteContextArrivesWhole(t, true)
}

func TestNaniteLargeAuthoredContextArrivesWhole(t *testing.T) {
	testNaniteContextArrivesWhole(t, false)
}

func testNaniteContextArrivesWhole(t *testing.T, withProfile bool) {
	t.Helper()
	model := newFakeModel(t)
	naniteConfig(t, model.srv.URL)
	agents := t.TempDir()
	t.Setenv("SURFACE_AGENTS_DIR", agents)
	seat := filepath.Join(agents, "profilefacts")
	if err := os.MkdirAll(filepath.Join(seat, "context"), 0700); err != nil {
		t.Fatal(err)
	}
	starter, err := os.ReadFile("internal/agent/seat/agent.md")
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(seat, "agent.md"), []byte(strings.ReplaceAll(string(starter), "{{app}}", "profilefacts")), 0600); err != nil { //nolint:gosec // fixed filename in the test-owned temporary seat
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(seat, "host.yaml"), []byte("kind: embedded\nlifetime: application\napplication_id: profilefacts\nruntime:\n  provider: anthropic\n"), 0600); err != nil {
		t.Fatal(err)
	}
	// Synthetic carryover/roster/knowledge: about 12,000 tokens across three files.
	// No real agent content belongs in this public regression.
	var authored []string
	for _, name := range []string{"carryover", "roster", "knowledge"} {
		body := "# " + name + "\n" + strings.Repeat("Synthetic fact. ", 1000) + "\nEND-" + name
		authored = append(authored, body)
		if err = os.WriteFile(filepath.Join(seat, "context", name+".md"), []byte(body), 0600); err != nil { //nolint:gosec // fixed fixture names in the test's temporary seat
			t.Fatal(err)
		}
	}
	modules := []string{"contextfixture"}
	if withProfile {
		modules = append(modules, "profile-fixture")
	}
	app, err := New(t.Context(), Options{Name: "profilefacts", DataDir: t.TempDir(), Modules: modules})
	if err != nil {
		t.Fatal(err)
	}
	if err = app.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(func() { srv.CloseClientConnections(); srv.Close(); _ = app.Stop(context.Background()) })
	var conv struct {
		ID string `json:"conversation_id"`
	}
	do(t, srv, "POST", "/api/agent/agents/profilefacts/conversation", "{}", &conv)
	var att struct {
		ID string `json:"attachment_id"`
	}
	do(t, srv, "POST", "/api/agent/conversations/"+conv.ID+"/attachments", `{"role":"controller","stream":"committed"}`, &att)
	a := &lateApp{t: t, srv: srv, conv: conv.ID, att: att.ID}
	if withProfile {
		if code := do(t, srv, "POST", "/api/agent/profiles/pin", `{"profile":"profile-fixture"}`, nil); code != 200 {
			t.Fatalf("pin: %d", code)
		}
	}
	if code := do(t, srv, "POST", "/api/agent/conversations/"+conv.ID+"/turns", `{"attachment":"`+att.ID+`","text":"review this agent"}`, nil); code != 202 {
		t.Fatalf("turn: %d", code)
	}
	a.partsUntil("Answer 1.")
	a.waitIdle()
	var req any
	if err = json.Unmarshal([]byte(model.request(1)), &req); err != nil {
		t.Fatal(err)
	}
	var texts []string
	var collect func(any)
	collect = func(v any) {
		switch v := v.(type) {
		case string:
			texts = append(texts, v)
		case []any:
			for _, x := range v {
				collect(x)
			}
		case map[string]any:
			for _, x := range v {
				collect(x)
			}
		}
	}
	collect(req)
	sent := strings.Join(texts, "\n")
	if withProfile {
		for name, file := range fixtureProfile {
			if strings.HasPrefix(name, "context/") && !strings.Contains(sent, strings.TrimSpace(string(file.Data))) {
				t.Errorf("profile context was cut: %s", name)
			}
		}
	}
	for _, body := range authored {
		if !strings.Contains(sent, body) {
			t.Errorf("authored context was trimmed or skipped: %.20s", body)
		}
	}
	if strings.Contains(sent, "trimmed to fit the context slot") {
		t.Fatal("context was trimmed")
	}
}

func TestNaniteAgentConfigOverridesRuntimeLimits(t *testing.T) {
	model := newFakeModel(t)
	model.script("fixture_list")
	naniteConfig(t, model.srv.URL)
	path := os.Getenv("SURFACE_AGENT_CONFIG")
	raw, err := os.ReadFile(path) //nolint:gosec // naniteConfig just set this path to a test-owned temporary file
	if err != nil {
		t.Fatal(err)
	}
	var cfg map[string]any
	if err = json.Unmarshal(raw, &cfg); err != nil {
		t.Fatal(err)
	}
	cfg["max_tokens"], cfg["max_steps"] = 1234, 1
	raw, err = json.Marshal(cfg)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, raw, 0600); err != nil { //nolint:gosec // the same test-owned config file created by naniteConfig
		t.Fatal(err)
	}
	app, err := New(t.Context(), Options{Name: "limits", DataDir: t.TempDir(), Modules: []string{"contextfixture"}})
	if err != nil {
		t.Fatal(err)
	}
	if err = app.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(func() { srv.CloseClientConnections(); srv.Close(); _ = app.Stop(context.Background()) })
	var conv struct {
		ID string `json:"conversation_id"`
	}
	do(t, srv, "POST", "/api/agent/agents/limits/conversation", "{}", &conv)
	var att struct {
		ID string `json:"attachment_id"`
	}
	do(t, srv, "POST", "/api/agent/conversations/"+conv.ID+"/attachments", `{"role":"controller","stream":"committed"}`, &att)
	a := &lateApp{t: t, srv: srv, conv: conv.ID, att: att.ID}
	if code := do(t, srv, "POST", "/api/agent/conversations/"+conv.ID+"/turns", `{"attachment":"`+att.ID+`","text":"look at fixture.notes"}`, nil); code != 202 {
		t.Fatalf("turn: %d", code)
	}
	a.partsUntil("Answer 2.")
	a.waitIdle()
	if model.count() != 2 {
		t.Fatalf("requests=%d, want tool step and closing reply", model.count())
	}
	for n := 1; n <= 2; n++ {
		var req struct {
			MaxTokens  int `json:"max_tokens"`
			ToolChoice struct {
				Type string `json:"type"`
			} `json:"tool_choice"`
		}
		if err := json.Unmarshal([]byte(model.request(n)), &req); err != nil {
			t.Fatal(err)
		}
		if req.MaxTokens != 1234 {
			t.Errorf("request %d max_tokens=%d", n, req.MaxTokens)
		}
		if n == 2 && req.ToolChoice.Type != "none" {
			t.Fatal("max_steps did not force a closing reply without tools")
		}
	}
}

// A deliberately large authored profile proves the core carries every byte without
// coupling runtime regressions to an optional module's implementation or prose.
var fixtureProfile = fstest.MapFS{
	"agent.md":           {Data: []byte("---\nschema_version: \"2\"\ndefinition_id: def:profile-fixture\nrevision: \"1\"\nname: profile-fixture\ndescription: Synthetic context fixture.\nbehavior:\n  purpose: Exercise module context delivery.\nrequirements: {}\nharness_profile:\n  permissions:\n    profile: default\ncontinuity:\n  mode: durable\n---\nUse the supplied facts.\n")},
	"context/facts.md":   {Data: []byte("# Facts\n" + strings.Repeat("A synthetic fact for the profile. ", 1200) + "\nEND-PROFILE-FACTS")},
	"context/lessons.md": {Data: []byte("# Lessons\n" + strings.Repeat("A synthetic lesson for the profile. ", 1200) + "\nEND-PROFILE-LESSONS")},
}

type profileFixtureModule struct{ module.Base }

func (profileFixtureModule) Manifest() module.Manifest {
	return module.Manifest{ID: "profile-fixture", Title: "Profile fixture", Profile: fixtureProfile}
}
func init() { module.Register(profileFixtureModule{}) }
