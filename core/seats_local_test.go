package core

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Local Nanite seats end to end: a seat's own MCP servers (.mcp.json) in-process, a seat of
// kind stable, a seat tool's approval answered in chat, and each seat's usage.

// TestMain lets the test binary stand in for a seat's MCP server: with SURFACE_TEST_MCP set
// it serves MCP on stdio instead of running the tests.
func TestMain(m *testing.M) {
	if os.Getenv("SURFACE_TEST_MCP") == "1" {
		serveTestMCP()
		return
	}
	os.Exit(m.Run())
}

// serveTestMCP is a small stdio MCP server, "probe", with two tools: echo (read-only, so it
// runs unasked) and stamp (a write, so it asks first), which writes the file PROBE_STAMP.
func serveTestMCP() {
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 0, 1<<16), 1<<22)
	out := json.NewEncoder(os.Stdout)
	for in.Scan() {
		var req struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
		}
		if json.Unmarshal(in.Bytes(), &req) != nil || len(req.ID) == 0 {
			continue // a notification
		}
		var result any
		switch req.Method {
		case "initialize":
			var p struct {
				Version string `json:"protocolVersion"`
			}
			_ = json.Unmarshal(req.Params, &p)
			result = map[string]any{"protocolVersion": p.Version, "capabilities": map[string]any{"tools": map[string]any{}},
				"serverInfo": map[string]any{"name": "probe", "version": "1"}}
		case "tools/list":
			schema := map[string]any{"type": "object", "properties": map[string]any{"text": map[string]any{"type": "string"}}}
			result = map[string]any{"tools": []any{
				map[string]any{"name": "echo", "description": "Echo the text back.", "inputSchema": schema, "annotations": map[string]any{"readOnlyHint": true}},
				map[string]any{"name": "stamp", "description": "Stamp the probe file.", "inputSchema": schema},
			}}
		case "tools/call":
			var p struct {
				Name string `json:"name"`
				Args struct {
					Text string `json:"text"`
				} `json:"arguments"`
			}
			_ = json.Unmarshal(req.Params, &p)
			text := "echo: " + p.Args.Text
			if p.Name == "stamp" {
				text = "stamped"
				if err := os.WriteFile(os.Getenv("PROBE_STAMP"), []byte("stamped"), 0o600); err != nil { //nolint:gosec // the test's own file, named by the test
					text = err.Error()
				}
			}
			result = map[string]any{"content": []any{map[string]any{"type": "text", "text": text}}}
		case "ping":
			result = map[string]any{}
		default:
			_ = out.Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "error": map[string]any{"code": -32601, "message": "no method " + req.Method}})
			continue
		}
		_ = out.Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": result})
	}
}

// testSeat is a seat folder to write: its host.yaml, and whether it has the probe MCP server.
type testSeat struct {
	id, host string
	mcp      bool
}

const embeddedSeatHost = "kind: embedded\nlifetime: application\napplication_id: seatapp\npermissions:\n  mode: default\n"

// writeSeats writes the seats into a new seats folder and points the app at it. A seat with
// mcp has .mcp.json naming the probe server (this test binary), stamping stamp.
func writeSeats(t *testing.T, stamp string, seats ...testSeat) {
	t.Helper()
	root := t.TempDir()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	starter, err := os.ReadFile(filepath.Join("internal", "agent", "seat", "agent.md"))
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range seats {
		dir := filepath.Join(root, s.id)
		if err := os.MkdirAll(dir, 0o750); err != nil {
			t.Fatal(err)
		}
		files := map[string]string{"agent.md": strings.ReplaceAll(string(starter), "{{app}}", s.id), "host.yaml": s.host}
		if s.mcp {
			raw, _ := json.Marshal(map[string]any{"mcpServers": map[string]any{"probe": map[string]any{
				"command": exe, "env": map[string]string{"SURFACE_TEST_MCP": "1", "PROBE_STAMP": stamp}}}})
			files[".mcp.json"] = string(raw)
		}
		for name, text := range files {
			if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	t.Setenv("SURFACE_SEATS_DIR", root)
}

// startSeatApp starts an app on the Nanite runner with the fake model and the seats written.
func startSeatApp(t *testing.T, stamp string, seats ...testSeat) (*fakeModel, *httptest.Server) {
	t.Helper()
	model := newFakeModel(t)
	naniteConfig(t, model.srv.URL)
	writeSeats(t, stamp, seats...)
	app, err := New(t.Context(), Options{Name: "seatapp", Title: "Seats", DataDir: t.TempDir(), Modules: []string{"contextfixture"}})
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(func() { srv.CloseClientConnections(); srv.Close(); _ = app.Stop(context.Background()) })
	return model, srv
}

// seatChat opens a seat's conversation as the chat window does and attaches to it.
func seatChat(t *testing.T, srv *httptest.Server, seat string) *lateApp {
	t.Helper()
	var sess struct {
		ConversationID string `json:"conversation_id"`
	}
	if code := do(t, srv, "POST", "/api/agent/seats/"+seat+"/sessions", "", &sess); code != 200 || sess.ConversationID == "" {
		t.Fatalf("open seat %s: %d %+v", seat, code, sess)
	}
	var att struct {
		ID string `json:"attachment_id"`
	}
	do(t, srv, "POST", "/api/agent/conversations/"+sess.ConversationID+"/attachments", `{"role":"controller","stream":"committed"}`, &att)
	return &lateApp{t: t, srv: srv, conv: sess.ConversationID, att: att.ID}
}

// say sends a turn and returns its run.
func (a *lateApp) say(text string) string {
	a.t.Helper()
	var r struct {
		RunID string `json:"run_id"`
	}
	if code := do(a.t, a.srv, "POST", "/api/agent/conversations/"+a.conv+"/turns", `{"attachment":"`+a.att+`","text":"`+text+`"}`, &r); code != 202 {
		a.t.Fatalf("turn %q: %d", text, code)
	}
	return r.RunID
}

// finished waits for the run's end in the run log, and for the conversation to be free.
func (a *lateApp) finished(run string) {
	a.t.Helper()
	a.until("run "+run+" finished", func() bool {
		for _, r := range a.runs() {
			if r.RunID == run && r.Status != "" {
				if r.Status != "finished" {
					a.t.Fatalf("run %s: %s", run, r.Status)
				}
				return true
			}
		}
		return false
	})
	a.waitIdle()
}

type listedSeat struct {
	Seat  string `json:"seat"`
	Error string `json:"error"`
	Usage struct {
		Turns      int `json:"turns"`
		Input      int `json:"input_tokens"`
		Output     int `json:"output_tokens"`
		CacheRead  int `json:"cache_read_tokens"`
		CacheWrite int `json:"cache_write_tokens"`
	} `json:"usage"`
}

func listSeats(t *testing.T, srv *httptest.Server) map[string]listedSeat {
	t.Helper()
	var list struct {
		Seats []listedSeat `json:"seats"`
	}
	if code := do(t, srv, "GET", "/api/agent/seats", "", &list); code != 200 {
		t.Fatalf("seats: %d", code)
	}
	out := map[string]listedSeat{}
	for _, s := range list.Seats {
		out[s.Seat] = s
	}
	return out
}

// A seat's .mcp.json servers run in-process: the seat's catalog has the server's tools, and a
// turn calls one and gets its result.
func TestSeatMCPServerRunsInProcess(t *testing.T) {
	model, srv := startSeatApp(t, filepath.Join(t.TempDir(), "stamp"), testSeat{id: "prober", host: embeddedSeatHost, mcp: true})
	if s := listSeats(t, srv)["prober"]; s.Error != "" {
		t.Fatalf("the seat did not open: %s", s.Error)
	}
	a := seatChat(t, srv, "prober")
	model.script(`mcp__probe__echo|{"text":"hello seat"}`)
	a.finished(a.say("echo it"))
	if !strings.Contains(model.request(1), `"mcp__probe__echo"`) || !strings.Contains(model.request(1), `"mcp__probe__stamp"`) {
		t.Fatal("the seat's catalog does not have its MCP server's tools")
	}
	if !strings.Contains(model.request(2), "echo: hello seat") {
		t.Fatalf("the tool's result did not reach the model: %s", model.request(2))
	}
	var runs []struct {
		Agent string   `json:"agent"`
		Tools []string `json:"tools"`
	}
	do(t, srv, "GET", "/api/agent/runs", "", &runs)
	if len(runs) != 1 || runs[0].Agent != "seat.prober" || len(runs[0].Tools) != 1 || runs[0].Tools[0] != "mcp__probe__echo" {
		t.Fatalf("runs: %+v", runs)
	}
	// The embedded agent does not get the seat's servers.
	emb := &lateApp{t: t, srv: srv}
	var conv struct {
		ID string `json:"conversation_id"`
	}
	do(t, srv, "POST", "/api/agent/agents/seatapp/conversation", "{}", &conv)
	var att struct {
		ID string `json:"attachment_id"`
	}
	do(t, srv, "POST", "/api/agent/conversations/"+conv.ID+"/attachments", `{"role":"controller","stream":"committed"}`, &att)
	emb.conv, emb.att = conv.ID, att.ID
	n := model.count()
	emb.finished(emb.say("hello"))
	if strings.Contains(model.request(n+1), "mcp__probe__") {
		t.Error("the embedded agent was given the seat's MCP tools")
	}
}

// A seat of kind stable (on-demand, with a seat_id) opens in-process and answers; a stable
// seat set up wrong is listed with the reason and not opened.
func TestStableSeatRunsInProcess(t *testing.T) {
	model, srv := startSeatApp(t, filepath.Join(t.TempDir(), "stamp"),
		testSeat{id: "steady", host: "kind: stable\nlifetime: on-demand\nseat_id: steady\npermissions:\n  mode: default\n", mcp: true},
		testSeat{id: "noseat", host: "kind: stable\nlifetime: on-demand\n"},
		testSeat{id: "appstable", host: "kind: stable\nlifetime: application\napplication_id: seatapp\nseat_id: appstable\n"})
	seats := listSeats(t, srv)
	if seats["steady"].Error != "" {
		t.Fatalf("the stable seat did not open: %s", seats["steady"].Error)
	}
	for _, id := range []string{"noseat", "appstable"} {
		if !strings.Contains(seats[id].Error, "stable requires durable continuity, on-demand lifetime and seat_id only") {
			t.Errorf("%s: error %q", id, seats[id].Error)
		}
		if code := do(t, srv, "POST", "/api/agent/seats/"+id+"/sessions", "", nil); code != 502 {
			t.Errorf("%s opened: %d", id, code)
		}
	}
	a := seatChat(t, srv, "steady")
	model.script(`mcp__probe__echo|{"text":"steady"}`)
	a.finished(a.say("echo it"))
	a.partsUntil("Answer 2.")
	if !strings.Contains(model.request(2), "echo: steady") {
		t.Fatalf("the stable seat's tool result: %s", model.request(2))
	}
}

// A seat tool that asks first is answered in chat the way the embedded agent's are (the
// conversation's approval.request, POST .../approvals/{id}): denied, it does not run; allowed,
// it runs.
func TestSeatToolApprovalAnsweredInChat(t *testing.T) {
	stamp := filepath.Join(t.TempDir(), "stamp")
	model, srv := startSeatApp(t, stamp, testSeat{id: "prober", host: embeddedSeatHost, mcp: true})
	a := seatChat(t, srv, "prober")
	ask := func(text string) (run, approval string) {
		t.Helper()
		model.script(`mcp__probe__stamp|{"text":"x"}`)
		run = a.say(text)
		lines := a.streamUntil(run, `"approval.request"`)
		var req struct {
			ApprovalID string `json:"approval_id"`
		}
		_ = json.Unmarshal([]byte(lines[len(lines)-1]), &req)
		if req.ApprovalID == "" || !strings.Contains(lines[len(lines)-1], "mcp__probe__stamp") {
			t.Fatalf("the approval request: %s", lines[len(lines)-1])
		}
		return run, req.ApprovalID
	}
	answer := func(approval, decision string) {
		t.Helper()
		if code := do(t, srv, "POST", "/api/agent/conversations/"+a.conv+"/approvals/"+approval,
			fmt.Sprintf(`{"attachment":%q,"decision":%q,"scope":"once"}`, a.att, decision), nil); code != 204 {
			t.Fatalf("answering %s: %d", decision, code)
		}
	}

	run, approval := ask("stamp it")
	answer(approval, "deny")
	a.finished(run)
	if _, err := os.Stat(stamp); !os.IsNotExist(err) {
		t.Fatalf("a denied tool ran: %v", err)
	}
	if body := model.request(2); !strings.Contains(body, `"tool_result"`) || strings.Contains(body, "stamped") {
		t.Fatalf("the model was not told the call was refused: %s", body)
	}

	run, approval = ask("stamp it now")
	answer(approval, "allow")
	a.finished(run)
	if b, err := os.ReadFile(stamp); err != nil || string(b) != "stamped" { //nolint:gosec // the test's own file
		t.Fatalf("an allowed tool did not run: %q %v", b, err)
	}
	if !strings.Contains(model.request(4), "stamped") {
		t.Fatalf("the tool's result did not reach the model: %s", model.request(4))
	}
}

// Each seat's runs are logged as that seat's, and the seats list says what each used.
func TestSeatUsageIsRecordedPerSeat(t *testing.T) {
	_, srv := startSeatApp(t, filepath.Join(t.TempDir(), "stamp"),
		testSeat{id: "alpha", host: embeddedSeatHost}, testSeat{id: "beta", host: embeddedSeatHost})
	alpha, beta := seatChat(t, srv, "alpha"), seatChat(t, srv, "beta")
	alpha.finished(alpha.say("one"))
	alpha.finished(alpha.say("two"))
	beta.finished(beta.say("three"))

	var runs []struct {
		Agent  string `json:"agent"`
		Output int    `json:"output"`
	}
	do(t, srv, "GET", "/api/agent/runs?agent=seat.alpha", "", &runs)
	if len(runs) != 2 || runs[0].Agent != "seat.alpha" || runs[1].Agent != "seat.alpha" || runs[0].Output != 12 {
		t.Fatalf("alpha's runs: %+v", runs)
	}
	seats := listSeats(t, srv)
	// The fake model answers each turn with 120 uncached in, 900 cache read, 40 written, 12 out.
	for id, turns := range map[string]int{"alpha": 2, "beta": 1} {
		u := seats[id].Usage
		if u.Turns != turns || u.Input != 120*turns || u.CacheRead != 900*turns || u.CacheWrite != 40*turns || u.Output != 12*turns {
			t.Errorf("%s usage: %+v", id, u)
		}
	}
	if code := do(t, srv, "GET", "/api/agent/runs?agent=seat.nobody", "", &runs); code != http.StatusOK || len(runs) != 0 {
		t.Fatalf("nobody's runs: %d %+v", code, runs)
	}
}
