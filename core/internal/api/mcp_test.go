package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hollis-labs/surface/core/internal/kernel"
	"github.com/hollis-labs/surface/module"
)

var mcpRuns atomic.Int32

type mcpTestModule struct{ module.Base }

func (mcpTestModule) Manifest() module.Manifest {
	run := func(context.Context, module.Host, json.RawMessage) (any, error) { mcpRuns.Add(1); return "done", nil }
	in := json.RawMessage(`{"type":"object"}`)
	return module.Manifest{ID: "mcptest", Title: "MCP test", Tools: []module.Tool{
		{Name: "mcptest_read", Level: module.LevelRead, Description: "r", Input: in, Run: run},
		{Name: "mcptest_write", Level: module.LevelWrite, Description: "w", Input: in, Run: run,
			Describe: func(json.RawMessage) string { return "write a thing" }},
		{Name: "mcptest_confirm", Level: module.LevelConfirm, Description: "c", Input: in, Run: run},
	}}
}

func init() { module.Register(mcpTestModule{}) }

func mcpApp(t *testing.T) (*kernel.App, *httptest.Server) {
	t.Helper()
	ctx := context.Background()
	a, err := kernel.New(ctx, kernel.Options{Name: "mcpt", Title: "MCP test", DataDir: t.TempDir(), Modules: []string{"mcptest"}})
	if err != nil {
		t.Fatal(err)
	}
	if err := a.Start(ctx); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(Handler(a, nil))
	t.Cleanup(srv.Close)
	return a, srv
}

func mcpCall(t *testing.T, srv *httptest.Server, caller, body string) map[string]any {
	t.Helper()
	req, _ := http.NewRequest("POST", srv.URL+"/mcp", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if caller != "" {
		req.Header.Set("X-Surface-Agent", caller)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var v map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&v); err != nil {
		t.Fatalf("decode (%d): %v", resp.StatusCode, err)
	}
	return v
}

// answerNext answers the next open card with o, once it appears.
func answerNext(t *testing.T, a *kernel.App, o module.CardOutcome) <-chan module.Card {
	ch := make(chan module.Card, 1)
	go func() {
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			open, _ := a.Cards().List(context.Background(), false)
			for _, c := range open {
				if strings.HasPrefix(c.Subject, "mcp:") {
					_, _ = a.Cards().Respond(context.Background(), c.ID, o)
					ch <- c
					return
				}
			}
			time.Sleep(20 * time.Millisecond)
		}
		close(ch)
	}()
	return ch
}

func isError(v map[string]any) bool {
	r, _ := v["result"].(map[string]any)
	return r != nil && r["isError"] == true
}

func TestMCPListsAllLevelsToANamedCaller(t *testing.T) {
	_, srv := mcpApp(t)
	anon := mcpCall(t, srv, "", `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)
	if n := len(anon["result"].(map[string]any)["tools"].([]any)); n == 0 {
		t.Fatal("anonymous list is empty")
	}
	for _, x := range anon["result"].(map[string]any)["tools"].([]any) {
		if n := x.(map[string]any)["name"].(string); n == "mcptest_write" || n == "mcptest_confirm" {
			t.Errorf("anonymous client sees %s", n)
		}
	}
	if v := mcpCall(t, srv, "", `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"mcptest_write"}}`); !isError(v) {
		t.Fatalf("an anonymous write must be refused at once: %v", v)
	}
	v := mcpCall(t, srv, "seat-host:skills", `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)
	names := map[string]bool{}
	for _, x := range v["result"].(map[string]any)["tools"].([]any) {
		names[x.(map[string]any)["name"].(string)] = true
	}
	for _, n := range []string{"mcptest_read", "mcptest_write", "mcptest_confirm"} {
		if !names[n] {
			t.Errorf("%s not listed", n)
		}
	}
}

func TestMCPWriteAsksAndAlwaysStands(t *testing.T) {
	a, srv := mcpApp(t)
	before := mcpRuns.Load()
	// a read runs at once
	if v := mcpCall(t, srv, "seat-host:skills", `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"mcptest_read"}}`); isError(v) {
		t.Fatalf("read: %v", v)
	}
	// a write asks; "deny" refuses it
	got := answerNext(t, a, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "deny"}}})
	if v := mcpCall(t, srv, "seat-host:skills", `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"mcptest_write"}}`); !isError(v) {
		t.Fatalf("a denied write must fail: %v", v)
	}
	c := <-got
	if c.Kind != "choice" || !strings.Contains(c.Title, "mcptest_write") || !strings.Contains(string(c.Payload), "seat-host:skills wants to: write a thing") {
		t.Fatalf("card = %+v %s", c, c.Payload)
	}
	// "always" runs it and stands for that caller
	answerNext(t, a, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "always"}}})
	if v := mcpCall(t, srv, "seat-host:skills", `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"mcptest_write"}}`); isError(v) {
		t.Fatalf("allowed write: %v", v)
	}
	if v := mcpCall(t, srv, "seat-host:skills", `{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"mcptest_write"}}`); isError(v) {
		t.Fatalf("standing grant should run without asking: %v", v)
	}
	if open, _ := a.Cards().List(context.Background(), false); len(open) != 0 {
		t.Fatalf("a standing grant asked again: %d open cards", len(open))
	}
	// another caller is asked again
	answerNext(t, a, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "once"}}})
	if v := mcpCall(t, srv, "seat-host:other", `{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"mcptest_write"}}`); isError(v) {
		t.Fatalf("once: %v", v)
	}
	if n := mcpRuns.Load() - before; n != 4 {
		t.Fatalf("runs = %d, want 4 (read, always, standing, once)", n)
	}
	// The standing answer is listed, and once revoked the caller is asked again.
	resp, err := http.Get(srv.URL + "/api/mcp/grants")
	if err != nil {
		t.Fatal(err)
	}
	var grants []map[string]string
	_ = json.NewDecoder(resp.Body).Decode(&grants)
	_ = resp.Body.Close()
	if len(grants) != 1 || grants[0]["caller"] != "seat-host:skills" || grants[0]["tool"] != "mcptest_write" {
		t.Fatalf("grants = %v", grants)
	}
	req, _ := http.NewRequest("DELETE", srv.URL+"/api/mcp/grants?caller=seat-host:skills&tool=mcptest_write", nil)
	if resp, err := http.DefaultClient.Do(req); err != nil || resp.StatusCode != http.StatusNoContent {
		t.Fatalf("revoke: %v", err)
	}
	answerNext(t, a, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "deny"}}})
	if v := mcpCall(t, srv, "seat-host:skills", `{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"mcptest_write"}}`); !isError(v) {
		t.Fatalf("after revoke the caller must be asked (and here denied): %v", v)
	}
}

func TestMCPConfirmAsksEveryTime(t *testing.T) {
	a, srv := mcpApp(t)
	for i, action := range []string{"approve", "reject"} {
		got := answerNext(t, a, module.CardOutcome{Status: "submitted", Decisions: []module.CardDecision{{ItemID: "approval", Action: action}}})
		v := mcpCall(t, srv, "seat-host:skills", `{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"mcptest_confirm"}}`)
		if c := <-got; c.Kind != "approval" || c.Risk != "high" {
			t.Fatalf("call %d: card %+v", i, c)
		}
		if (action == "approve") == isError(v) {
			t.Fatalf("call %d (%s): %v", i, action, v)
		}
	}
}

// A seat's held questions carry who asked and where to send the answer; a late answer to one
// is not queued for the embedded agent, and the seat's host marks it delivered.
func TestMCPCardsCarryTheAskingAgent(t *testing.T) {
	a, srv := mcpApp(t)
	req, _ := http.NewRequest("POST", srv.URL+"/mcp", strings.NewReader(
		`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"card_ask","arguments":{"hold":true,"kind":"choice","title":"Q","payload":{"question":"Q?","options":[{"id":"y","label":"Yes"}]}}}}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Surface-Agent", "Agent Designer")
	req.Header.Set("X-Surface-Reply-To", "agent-designer.s1")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	ctx := context.Background()
	list, err := a.Cards().List(ctx, true)
	if err != nil || len(list) != 1 {
		t.Fatalf("cards: %v %v", list, err)
	}
	c := list[0]
	if c.Agent != "Agent Designer" || c.ReplyTo != "agent-designer.s1" || c.Status != "abandoned" {
		t.Fatalf("card = %+v", c)
	}
	if _, err = a.Cards().Respond(ctx, c.ID, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "y"}}}); err != nil {
		t.Fatal(err)
	}
	late, err := a.Cards().(interface {
		LateAnswers(context.Context) ([]module.Card, error)
	}).LateAnswers(ctx)
	if err != nil || len(late) != 0 {
		t.Fatalf("a seat's late answer is queued for the embedded agent: %v %v", late, err)
	}
	resp, err = http.Post(srv.URL+"/api/cards/"+c.ID+"/delivered", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	var marked map[string]bool
	_ = json.NewDecoder(resp.Body).Decode(&marked)
	_ = resp.Body.Close()
	if !marked["marked"] {
		t.Fatalf("delivered: %d %v", resp.StatusCode, marked)
	}
}

// A caller that names its session (X-Surface-Reply-To) is offered "for this session"; the
// answer lets that session through and no other.
func TestMCPApproveForTheSession(t *testing.T) {
	a, srv := mcpApp(t)
	call := func(session string) map[string]any {
		req, _ := http.NewRequest("POST", srv.URL+"/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"mcptest_write"}}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Surface-Agent", "seat-host:skills")
		req.Header.Set("X-Surface-Reply-To", session)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()
		var v map[string]any
		_ = json.NewDecoder(resp.Body).Decode(&v)
		return v
	}
	got := answerNext(t, a, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "session"}}})
	if v := call("skills.s1"); isError(v) {
		t.Fatalf("allowed for the session: %v", v)
	}
	if c := <-got; !strings.Contains(string(c.Payload), `"id":"session"`) {
		t.Fatalf("no session option: %s", c.Payload)
	}
	if v := call("skills.s1"); isError(v) {
		t.Fatalf("the same session should run without asking: %v", v)
	}
	answerNext(t, a, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "deny"}}})
	if v := call("skills.s2"); !isError(v) {
		t.Fatalf("another session must be asked (and here denied): %v", v)
	}
}

// A renamed agent: cards show the owner's name for it, its standing answers stay with its id.
func TestMCPDisplayNameKeepsGrants(t *testing.T) {
	a, srv := mcpApp(t)
	call := func(display string) map[string]any {
		req, _ := http.NewRequest("POST", srv.URL+"/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"mcptest_write"}}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Surface-Agent", "seat-host:skills")
		if display != "" {
			req.Header.Set("X-Surface-Agent-Display", display)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()
		var v map[string]any
		_ = json.NewDecoder(resp.Body).Decode(&v)
		return v
	}
	got := answerNext(t, a, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "always"}}})
	if v := call("Scout"); isError(v) {
		t.Fatalf("allowed: %v", v)
	}
	if c := <-got; c.Agent != "Scout" {
		t.Fatalf("card agent = %q, want the display name", c.Agent)
	}
	if v := call("Ranger"); isError(v) {
		t.Fatalf("renamed: the standing answer should still hold: %v", v)
	}
}

// X-Surface-Auto-Allow: write lets a named caller run write tools without a card; confirm
// tools still ask, and an anonymous caller gets nothing extra.
func TestMCPAutoAllowWrites(t *testing.T) {
	a, srv := mcpApp(t)
	call := func(agent, tool string) map[string]any {
		req, _ := http.NewRequest("POST", srv.URL+"/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"`+tool+`"}}`))
		req.Header.Set("Content-Type", "application/json")
		if agent != "" {
			req.Header.Set("X-Surface-Agent", agent)
		}
		req.Header.Set("X-Surface-Auto-Allow", "write")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()
		var v map[string]any
		_ = json.NewDecoder(resp.Body).Decode(&v)
		return v
	}
	if v := call("seat-host:skills", "mcptest_write"); isError(v) {
		t.Fatalf("auto-allowed write: %v", v)
	}
	if v := call("", "mcptest_write"); !isError(v) {
		t.Fatalf("anonymous write must still be refused: %v", v)
	}
	got := answerNext(t, a, module.CardOutcome{Status: "submitted", Decisions: []module.CardDecision{{ItemID: "approval", Action: "reject"}}})
	if v := call("seat-host:skills", "mcptest_confirm"); !isError(v) {
		t.Fatalf("confirm must still ask (and here be rejected): %v", v)
	}
	if c := <-got; c.Kind != "approval" {
		t.Fatalf("confirm card %+v", c)
	}
}
