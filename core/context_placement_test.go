package core

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// sentPrefix is a model request's cached prefix (its system blocks and tools, as sent,
// without their cache_control markers) and the content of its last message, where a turn's
// context goes. The markers are left out: Nanite marks a slot for caching once it is
// unchanged from the turn before, so turn 2 has one that turn 1 cannot have; they say where
// to write the cache, not what is in it.
func sentPrefix(t *testing.T, body string) (prefix, last string) {
	t.Helper()
	var req struct {
		System   []map[string]any `json:"system"`
		Tools    []map[string]any `json:"tools"`
		Messages []struct {
			Content json.RawMessage `json:"content"`
		} `json:"messages"`
	}
	if err := json.Unmarshal([]byte(body), &req); err != nil || len(req.System) == 0 || len(req.Messages) == 0 {
		t.Fatalf("model request: %v: %.300s", err, body)
	}
	for _, b := range append(req.System, req.Tools...) {
		delete(b, "cache_control")
	}
	system, _ := json.Marshal(req.System)
	tools, _ := json.Marshal(req.Tools)
	return string(system) + "\n" + string(tools), string(req.Messages[len(req.Messages)-1].Content)
}

// The context Surface builds for each turn goes in the turn, not the system prefix: two
// turns with a different focus send a byte-identical system prefix, so the prompt cache
// holds, and each turn's context is in its own message. For the app's agent and a seat.
func TestTurnContextLeavesTheSystemPrefixAlone(t *testing.T) {
	model := newFakeModel(t)
	naniteConfig(t, model.srv.URL)
	// agent.json's extra standing instructions are static authored text: they belong in the
	// system prefix, not in the turn.
	const standing = "Standing note from agent json: always answer in haiku."
	cfgPath := os.Getenv("SURFACE_AGENT_CONFIG")
	withSystemText(t, cfgPath, standing)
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
	app, err := New(t.Context(), Options{Name: "placement", Title: "Placement", DataDir: t.TempDir(), Modules: []string{"contextfixture"}})
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(func() { srv.CloseClientConnections(); srv.Close(); _ = app.Stop(context.Background()) })

	twoTurns := func(t *testing.T, conv string, wantSystem bool) {
		var att struct {
			ID string `json:"attachment_id"`
		}
		do(t, srv, "POST", "/api/agent/conversations/"+conv+"/attachments", `{"role":"controller","stream":"committed"}`, &att)
		a := &lateApp{t: t, srv: srv, conv: conv, att: att.ID}
		turn := func(view, text string) string {
			do(t, srv, "POST", "/api/desk/actions", `{"type":"open","view":"`+view+`"}`, nil)
			code := 0
			a.until("the turn was accepted", func() bool {
				code = do(t, srv, "POST", "/api/agent/conversations/"+conv+"/turns", `{"attachment":"`+att.ID+`","text":"`+text+`"}`, nil)
				return code != http.StatusConflict
			})
			if code != 202 {
				t.Fatalf("turn %q: %d", text, code)
			}
			a.until("the model was asked: "+text, func() bool { return model.sentWith(text) != "" })
			a.waitIdle()
			return model.sentWith(text)
		}
		prefix1, last1 := sentPrefix(t, turn("fixture.notes", "question in fixture.notes "+conv))
		prefix2, last2 := sentPrefix(t, turn("fixture.document", "question in fixture.document "+conv))
		if prefix1 != prefix2 {
			i := 0
			for i < min(len(prefix1), len(prefix2)) && prefix1[i] == prefix2[i] {
				i++
			}
			t.Errorf("the system prefix changed between turns at byte %d:\n--- turn 1\n…%s…\n--- turn 2\n…%s…", i,
				prefix1[max(0, i-200):min(len(prefix1), i+200)], prefix2[max(0, i-200):min(len(prefix2), i+200)])
		}
		// The app agent's system text is in the system prefix, on both turns, and never in the
		// turn. A seat has its own instructions and takes none from agent.json.
		if got := strings.Contains(prefix1, standing) && strings.Contains(prefix2, standing); got != wantSystem {
			t.Errorf("agent.json system text in the system prefix = %v, want %v:\n%.600s", got, wantSystem, prefix1)
		}
		if strings.Contains(last1, standing) || strings.Contains(last2, standing) {
			t.Errorf("agent.json system text is in the turn:\n--- turn 1\n%.600s\n--- turn 2\n%.600s", last1, last2)
		}
		if !strings.Contains(last1, `In front: \"Notes\"`) || !strings.Contains(last2, `In front: \"Document\"`) {
			t.Errorf("each turn's context is not in its own message:\n--- turn 1\n%.600s\n--- turn 2\n%.600s", last1, last2)
		}
		// What the owner sees of the conversation is what they said and the answers.
		if events := a.eventsUntil("question in fixture.document"); strings.Contains(events, "In front:") {
			t.Errorf("the turn's context shows in the conversation's events: %.600s", events[strings.Index(events, "In front:")-200:])
		}
	}

	t.Run("app agent", func(t *testing.T) {
		var conv struct {
			ID string `json:"conversation_id"`
		}
		do(t, srv, "POST", "/api/agent/agents/placement/conversation", "{}", &conv)
		twoTurns(t, conv.ID, true)
	})
	t.Run("seat", func(t *testing.T) {
		var sess struct {
			ConversationID string `json:"conversation_id"`
		}
		do(t, srv, "POST", "/api/agent/seats/researcher/sessions", "", &sess)
		twoTurns(t, sess.ConversationID, false)
	})
}

// eventsUntil is the conversation's events as an attachment reads them, up to and including
// the last one that has want once the stream has gone quiet.
func (a *lateApp) eventsUntil(want string) string {
	t := a.t
	t.Helper()
	rctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(rctx, "GET", a.srv.URL+"/api/agent/conversations/"+a.conv+"/events?attachment="+a.att+"&after=0", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var all strings.Builder
	sc := bufio.NewScanner(resp.Body)
	sc.Buffer(make([]byte, 0, 1<<16), 1<<22)
	for sc.Scan() {
		all.WriteString(sc.Text() + "\n")
	}
	if !strings.Contains(all.String(), want) {
		t.Fatalf("the events lack %q", want)
	}
	return all.String()
}

// withSystemText adds agent.json's optional system text to the config at path.
func withSystemText(t *testing.T, path, text string) {
	t.Helper()
	var cfg map[string]any
	raw, err := os.ReadFile(path) //nolint:gosec // the test's own file
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &cfg); err != nil {
		t.Fatal(err)
	}
	cfg["system"] = text
	raw, _ = json.Marshal(cfg)
	if err = os.WriteFile(path, raw, 0o600); err != nil { //nolint:gosec // the test's own file
		t.Fatal(err)
	}
}
