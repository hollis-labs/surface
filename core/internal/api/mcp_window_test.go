package api

import (
	"context"
	"testing"
	"time"

	"github.com/hollis-labs/surface/module"
)

func TestMCPWriteWindow(t *testing.T) {
	old := mcpApproveTimeout
	mcpApproveTimeout = 2 * time.Second
	t.Cleanup(func() { mcpApproveTimeout = old })
	future := time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
	past := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	config := func(expiry string) string {
		return `{"expires_at":"` + expiry + `","callers":["seat-host:skills"],"tools":["mcptest_write","mcptest_confirm"]}`
	}
	for _, tc := range []struct {
		name, config, caller, tool string
		runs, asks                 bool
	}{
		{"default asks", "", "seat-host:skills", "mcptest_write", false, true},
		{"enabled write", config(future), "seat-host:skills", "mcptest_write", true, false},
		{"confirm still asks", config(future), "seat-host:skills", "mcptest_confirm", false, true},
		{"anonymous refused", config(future), "", "mcptest_write", false, false},
		{"other caller asks", config(future), "seat-host:other", "mcptest_write", false, true},
		{"other tool asks", `{"expires_at":"` + future + `","callers":["seat-host:skills"],"tools":["other_write"]}`, "seat-host:skills", "mcptest_write", false, true},
		{"expired asks", config(past), "seat-host:skills", "mcptest_write", false, true},
		{"invalid config asks", `{"enabled":true}`, "seat-host:skills", "mcptest_write", false, true},
		{"read unaffected", config(future), "", "mcptest_read", true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("SURFACE_MCP_WRITE_WINDOW", tc.config)
			a, srv := mcpApp(t)
			before := mcpRuns.Load()
			var answered <-chan module.Card
			if tc.asks {
				answered = answerNext(t, a, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "deny"}}, Decisions: []module.CardDecision{{ItemID: "approval", Action: "reject"}}})
			}
			v := mcpCall(t, srv, tc.caller, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"`+tc.tool+`"}}`)
			if isError(v) == tc.runs {
				t.Fatalf("runs=%v, response=%v", tc.runs, v)
			}
			want := int32(0)
			if tc.runs {
				want = 1
			}
			if got := mcpRuns.Load() - before; got != want {
				t.Fatalf("tool executions=%d, want %d", got, want)
			}
			if tc.asks {
				if c := <-answered; c.ID == "" {
					t.Fatal("expected an approval card")
				}
			} else {
				cards, err := a.Cards().List(context.Background(), true)
				if err != nil || len(cards) != 0 {
					t.Fatalf("unexpected cards: %v %v", cards, err)
				}
			}
			var grants int
			if err := a.DB().QueryRow("SELECT COUNT(*) FROM mcp_grants").Scan(&grants); err != nil || grants != 0 {
				t.Fatalf("persistent grants=%d, err=%v", grants, err)
			}
		})
	}
}

func TestMCPWriteWindowExpiresWithoutRestart(t *testing.T) {
	deadline := time.Now().UTC().Add(time.Hour)
	w := mcpWriteWindow{ExpiresAt: deadline, Callers: []string{"seat"}, Tools: []string{"write"}}
	tool := module.Tool{Name: "write", Level: module.LevelWrite}
	if !w.allows("seat", tool, deadline.Add(-time.Nanosecond)) {
		t.Fatal("positive control refused")
	}
	if w.allows("seat", tool, deadline) || w.allows("seat", tool, deadline.Add(time.Hour)) {
		t.Fatal("expired window allowed a call")
	}
}

func TestMCPWriteWindowRejectsMalformedConfiguration(t *testing.T) {
	good := `{"expires_at":"2030-01-01T00:00:00Z","callers":["seat"],"tools":["write"]}`
	for _, raw := range []string{`null`, `{}`, good + `{}`, `{"expires_at":"bad","callers":["seat"],"tools":["write"]}`, `{"expires_at":"2030-01-01T00:00:00Z","callers":["*"],"tools":["write"]}`} {
		if _, err := parseMCPWriteWindow(raw); err == nil {
			t.Errorf("accepted %s", raw)
		}
	}
	_, err := parseMCPWriteWindow(good)
	if err != nil {
		t.Fatal(err)
	}
}
