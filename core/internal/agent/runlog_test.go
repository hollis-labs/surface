package agent

import (
	"context"
	"database/sql"
	"encoding/json"
	"path/filepath"
	"testing"

	chatstream "github.com/hollis-labs/libs/ui/ui-go/chatstream"
	_ "modernc.org/sqlite"
)

// A run's tools come from the part's meta (as Nanite sends them) or the event's name; its
// usage from the final count; its model from the config unless the run names one.
func TestTheRunLogFollowsARun(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "x.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	ctx := context.Background()
	l, err := openRunLog(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	l.turn("r1", "errand:assist", "messaging", "default", "/agents/example")
	c := l.begin("r1", "anthropic-opus", "seat.scout")
	name, _ := json.Marshal("project_list")
	c.see(chatstream.Event{Verb: chatstream.VerbRunStart, Provider: "anthropic"})
	c.see(chatstream.Event{Verb: chatstream.VerbPartStart, Kind: "tool_call", Meta: map[string]json.RawMessage{"name": name}})
	c.see(chatstream.Event{Verb: chatstream.VerbPartStart, Kind: "tool_call", Name: "owner_inbox"})
	c.see(chatstream.Event{Verb: chatstream.VerbPartStart, Kind: "text"})
	c.see(chatstream.Event{Verb: chatstream.VerbRunFinish, Usage: &chatstream.Usage{Scope: chatstream.UsageFinal, UncachedInput: 6, CacheRead: 40, Output: 52}})
	l.end(c, RunFinished, "stop")
	got, err := l.recent(ctx, 5, "")
	if err != nil || len(got) != 1 {
		t.Fatalf("%v %v", got, err)
	}
	r := got[0]
	if r.AgentDir != "/agents/example" || r.Origin != "errand:assist" || r.Slot != "messaging" || r.Model != "anthropic-opus" || r.Provider != "anthropic" ||
		r.Status != RunFinished || r.Output != 52 || r.CacheRead != 40 || len(r.Tools) != 2 || r.Tools[0] != "project_list" || r.Agent != "seat.scout" {
		t.Fatalf("%+v", r)
	}
	// Another agent's run: kept apart in the filter and the usage.
	l.end(l.begin("r2", "anthropic-opus", "app"), RunFinished, "stop")
	if got, err = l.recent(ctx, 5, "seat.scout"); err != nil || len(got) != 1 || got[0].RunID != "r1" {
		t.Fatalf("seat.scout's runs: %v %v", got, err)
	}
	used, err := l.usage(ctx)
	if err != nil || used["seat.scout"] != (AgentUsage{Turns: 1, Input: 6, Output: 52, CacheRead: 40}) || used["app"].Turns != 1 {
		t.Fatalf("usage: %+v %v", used, err)
	}
}
