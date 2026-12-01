package agent

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	chat "github.com/hollis-labs/libs/agent/chat"
	"github.com/hollis-labs/libs/agent/steer"
	nanite "github.com/hollis-labs/nanite/agent"
	"github.com/hollis-labs/nanite/chatrunner"

	"github.com/hollis-labs/surface/core/internal/contextprofile"
	"github.com/hollis-labs/surface/module"
)

func pinned(t *testing.T, s *Service, p steer.Preset) string {
	t.Helper()
	ctx := t.Context()
	view, err := s.wire.svc.EnsureConversation(ctx, s.wire.agent)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.contexts.Put(ctx, p, "", "test"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.contexts.Pin(ctx, p.Name, contextprofile.Scope{Kind: contextprofile.ScopeConversation, ID: view.ConversationID}); err != nil {
		t.Fatal(err)
	}
	return view.ConversationID
}

// No pin, or a pinned context without tools_only: the hook says "no restriction"
// explicitly, never nil.
func TestTurnToolsIsExplicitlyUnrestrictedWithoutARestriction(t *testing.T) {
	s, _, _, _ := setup(t, Options{})
	hook := s.turnTools(func() bool { return false })
	for _, conversation := range []string{"conv_unpinned", pinned(t, s, steer.Preset{Name: "advisory", Tools: []string{"notes_read"}})} {
		p, err := hook(t.Context(), chat.Turn{ConversationID: conversation})
		if err != nil || p == nil || p.Restricted {
			t.Fatalf("%s: %+v, %v", conversation, p, err)
		}
	}
}

// A restricting pin on a runtime that does not report tool policy support refuses the
// turn in the real runner, before anything is sent to the model.
func TestTurnToolsRefusesWhenTheRuntimeDoesNotEnforce(t *testing.T) {
	s, _, _, _ := setup(t, Options{})
	conversation := pinned(t, s, steer.Preset{Name: "lookup", ToolsOnly: []string{"notes_read"}})
	var requests atomic.Int32
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer model.Close()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	key := filepath.Join(dir, "key")
	if err = os.WriteFile(key, []byte("test-key"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err = plantSeat(filepath.Join(dir, "seat"), "test"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("NANITE_DEFAULT_MODEL", "test-model")
	r, err := chatrunner.Open(t.Context(), chatrunner.Options{
		Agent: nanite.Options{Dir: filepath.Join(dir, "seat"), DataDir: filepath.Join(dir, "data"), GlobalSkillsDir: "-",
			Gateway: nanite.Gateway{BaseURL: model.URL, KeyRef: "file://" + key, Auth: "bearer"}},
		TurnTools: s.turnTools(func() bool { return false }),
	})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = r.Close() }()
	if !r.Agent().Capabilities().ToolPolicy {
		t.Fatal("this Nanite reports no tool policy; the refusal below would be the real case")
	}
	_, err = r.Start(context.Background(), chat.Turn{ConversationID: conversation, RunID: "run_1", Text: "hello"})
	var rejected *chat.RejectedError
	if !errors.As(err, &rejected) || rejected.Code != "context_not_applied" ||
		rejected.Message != "The tool restriction for context lookup could not be applied. Nothing was sent to the agent." {
		t.Fatalf("start: %v", err)
	}
	if n := requests.Load(); n != 0 {
		t.Fatalf("the model got %d requests", n)
	}
}

// The pin API answers the owner only; an agent (or anything else) is refused.
func TestContextPinAPIRefusesTheAgent(t *testing.T) {
	s, _, _, _ := setup(t, Options{})
	conversation := pinned(t, s, steer.Preset{Name: "lookup", ToolsOnly: []string{"notes_read"}})
	pin, err := s.contexts.PinFor(t.Context(), contextprofile.Scope{Kind: contextprofile.ScopeConversation, ID: conversation})
	if err != nil || pin == nil {
		t.Fatal(pin, err)
	}
	mux := http.NewServeMux()
	s.Mount(mux)
	for _, actor := range []module.Actor{module.ActorAgent, module.ActorOutside, module.ActorReflex, ""} {
		for _, c := range []struct{ method, path, body string }{
			{"POST", "/contexts/pin", `{"context":"lookup","scope":{"kind":"conversation","id":"` + conversation + `"}}`},
			{"DELETE", "/contexts/pin/" + pin.ID, ""},
			{"GET", "/contexts/active?scope=conversation:" + conversation, ""},
			{"DELETE", "/contexts/lookup", `{"revision":"x","reason":"r","force":true}`},
		} {
			w := httptest.NewRecorder()
			req := httptest.NewRequest(c.method, Prefix+c.path, strings.NewReader(c.body))
			mux.ServeHTTP(w, req.WithContext(module.WithActor(req.Context(), actor)))
			if w.Code != http.StatusForbidden {
				t.Fatalf("%q %s %s: %d %s", actor, c.method, c.path, w.Code, w.Body.String())
			}
		}
	}
	if p, perr := s.contexts.PinFor(t.Context(), contextprofile.Scope{Kind: contextprofile.ScopeConversation, ID: conversation}); perr != nil || p == nil || p.ID != pin.ID {
		t.Fatalf("a refused request changed the pin: %+v, %v", p, perr)
	}
	// The agent's own delete tool cannot force a pinned context away.
	rec, err := s.contexts.Get(t.Context(), "lookup")
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range s.contextTools() {
		if tool.Name == "context_profile_delete" {
			if _, err := tool.Call(t.Context(), []byte(`{"name":"lookup","revision":"`+rec.Revision+`","reason":"r","force":true}`)); !errors.Is(err, contextprofile.ErrPinned) {
				t.Fatalf("the agent deleted a pinned context: %v", err)
			}
		}
	}
}
