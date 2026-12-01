package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/hollis-labs/libs/agent/chat"
	"github.com/hollis-labs/nanite/chatrunner"
	"github.com/hollis-labs/surface/core/internal/events"
	"github.com/hollis-labs/surface/core/internal/kernel"
	"github.com/hollis-labs/surface/core/internal/storage"
	"github.com/hollis-labs/surface/module"
)

// The steering replay: a fixed set of synthetic turns goes through the conversation wire
// with the Nanite runner, the way the app sends the owner's messages, and what steering
// decided for each (slot, slots, why, routed, fired) must equal the golden file. It guards
// moving the selector, the classifier policy and the router into Nanite (E6): the move must
// not change a decision. Any difference fails, turn by turn.
//
//	go test ./internal/agent -run Replay -count=1           check
//	go test ./internal/agent -run Replay -count=1 -update   rewrite the golden file
//
// Only observeTurn reads the outcome; the fixture, the drive and the golden file do not
// depend on where the decision is made.

var updateReplay = flag.Bool("update", false, "rewrite testdata/steer_replay/golden.jsonl from this run")

const (
	replayFixture = "testdata/steer_replay/turns.json"
	replayGolden  = "testdata/steer_replay/golden.jsonl"
)

// replayFixtureFile is the fixture: the app's slots, layouts, reflexes, owner rules and
// classifier training, then the turns in order.
type replayFixtureFile struct {
	Slots []struct {
		Name   string   `json:"name"`
		About  string   `json:"about"`
		Module string   `json:"module"`
		Views  []string `json:"views"`
		Modes  []string `json:"modes"`
		Tools  []string `json:"tools"`
	} `json:"slots"`
	Layouts  map[string]map[string]any `json:"layouts"`
	Reflexes []json.RawMessage         `json:"reflexes"`
	Rules    []json.RawMessage         `json:"rules"`
	Training []struct {
		Text  string `json:"text"`
		Slot  string `json:"slot"`
		Times int    `json:"times"`
	} `json:"training"`
	Turns []replayTurn `json:"turns"`
}

// replayTurn is one turn: the desk as the owner sent it, in the shape of a context_turns
// row, and the owner's controls set just before it.
type replayTurn struct {
	ID        string   `json:"id"`
	Text      string   `json:"text"`
	View      string   `json:"view"`
	Module    string   `json:"module"`
	Mode      string   `json:"mode"`
	Layout    string   `json:"layout"`
	OpenViews []string `json:"open_views"`
	Auto      bool     `json:"auto"`
	// Selector, when set, is the surface.agent_selector setting from this turn on.
	Selector string `json:"selector"`
	// Pin, when set, is the slot the owner pins (context_switch) before the turn.
	Pin string `json:"pin"`
}

// replayOutcome is one golden line: what steering decided for a turn. Routed names the rule
// and its target only, never the message.
type replayOutcome struct {
	Turn   string        `json:"turn"`
	Slot   string        `json:"slot"`
	Slots  []string      `json:"slots"`
	Why    string        `json:"why"`
	Routed *replayRouted `json:"routed"`
	Fired  []string      `json:"fired"`
}

type replayRouted struct {
	Rule string `json:"rule"`
	Kind string `json:"kind"`
	Name string `json:"name"`
}

// observeTurn is the replay's one adapter: it reads what steering decided for the turn
// runID at the turn boundary, after the turn has run, from what the turn left behind:
//   - slot, slots, why and routed from the turn's context trace row (context_turns), which
//     the host writes from the selection and the route the turn ran with;
//   - fired from Nanite's steer activity for the run (its Steered event), which is where the
//     reflexes are matched on this wire.
//
// It calls no selector, classifier or router. When the decision moves into Nanite (libs
// steer Prepare, Runner.Steer), this function is the one to rewrite; the fixture and the
// golden file stay as they are.
func observeTurn(ctx context.Context, s *Service, conversation, runID string) (replayOutcome, error) {
	var out replayOutcome
	recent, err := s.trace.Recent(ctx, 1)
	if err != nil {
		return out, err
	}
	if len(recent) != 1 || recent[0].RunID != runID {
		return out, fmt.Errorf("no trace row for run %s", runID)
	}
	row := recent[0]
	out.Slot, out.Slots, out.Why = row.Slot, row.Slots, row.Why
	if row.Routed != "" {
		rule, target, _ := strings.Cut(row.Routed, " -> ")
		kind, name, _ := strings.Cut(target, ":")
		out.Routed = &replayRouted{Rule: rule, Kind: kind, Name: name}
	}
	out.Fired = append(out.Fired, row.Fired...) // the host's own reflexes, off the Nanite wire
	h, err := s.wire.svc.History(ctx, conversation, chat.HistoryOptions{Runs: 1})
	if err != nil {
		return out, err
	}
	for _, ev := range h.Events {
		if ev.RunID != runID || ev.Kind != chatrunner.ActivitySteer {
			continue
		}
		var v struct {
			Event string   `json:"event"`
			Fired []string `json:"fired"`
		}
		if err := json.Unmarshal(ev.Value, &v); err != nil {
			return out, err
		}
		if v.Event == "" { // the turn's own steering, not a host event during it
			out.Fired = append(out.Fired, v.Fired...)
		}
	}
	return out, nil
}

// replayKernel is the test kernel with a desk mode and a settings store that are safe to
// change between turns while the agent's worker reads them.
type replayKernel struct {
	*fakeKernel
	mu     sync.Mutex
	mode   string
	layout string
	cfg    *replayConfig
}

func (k *replayKernel) Situation(ctx context.Context) module.Situation {
	sit := k.fakeKernel.Situation(ctx)
	k.mu.Lock()
	sit.Mode, sit.Layout = k.mode, k.layout
	k.mu.Unlock()
	return sit
}

func (k *replayKernel) Config(string) module.Config { return k.cfg }

func (k *replayKernel) arrange(layout, mode string) {
	k.mu.Lock()
	k.layout, k.mode = layout, mode
	k.mu.Unlock()
}

type replayConfig struct {
	mu sync.Mutex
	m  map[string]any
}

func (c *replayConfig) String(key string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	v, _ := c.m[key].(string)
	return v
}

func (c *replayConfig) Bool(key string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if v, ok := c.m[key].(bool); ok {
		return v
	}
	return key == "agent_trace"
}

func (c *replayConfig) Int(key string) int {
	c.mu.Lock()
	defer c.mu.Unlock()
	v, _ := c.m[key].(int)
	return v
}

func (c *replayConfig) Set(_ context.Context, key string, v any) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m[key] = v
	return nil
}

func (c *replayConfig) Watch(string, func(any)) func() { return func() {} }

// replayService opens the agent on the Nanite wire over the fixture's app, with a local
// OpenAI-compatible server answering every model call.
func replayService(t *testing.T, fx replayFixtureFile) (*Service, *replayKernel) {
	t.Helper()
	t.Setenv("SURFACE_AGENT_CONFIG", filepath.Join(t.TempDir(), "none.json"))
	t.Setenv("SURFACE_AGENT_RUNNER", RunnerNanite)
	db, err := storage.Open(context.Background(), filepath.Join(t.TempDir(), "core.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	llm := httptest.NewServer(&fakeOpenAI{reply: "Done."})
	t.Cleanup(llm.Close)

	k := &replayKernel{fakeKernel: &fakeKernel{dataDir: t.TempDir(), db: db, bus: events.New(),
		desk: &fakeDesk{layouts: map[string]module.Layout{}}}, cfg: &replayConfig{m: map[string]any{}}}
	for name, setup := range fx.Layouts {
		k.desk.layouts[name] = module.Layout{Name: name, Setup: setup}
	}
	calls := &[]string{}
	for _, name := range []string{"notes_read", "scratch_list"} {
		k.tools = append(k.tools, tool(name, module.LevelRead, strings.Split(name, "_")[0], calls))
	}
	k.tools = append(k.tools,
		tool("notes_write", module.LevelWrite, "notes", calls),
		tool("scratch_add", module.LevelWrite, "scratch", calls),
		tool("desk_run_command", module.LevelWrite, "desk", calls),
		// The desk's own tools as the kernel has them, so a routed call changes the desk.
		kernel.BoundTool{Tool: module.Tool{Name: "desk_open", Description: "open", Level: module.LevelAct, Input: json.RawMessage(`{"type":"object"}`)}, Module: "desk",
			Call: func(ctx context.Context, in json.RawMessage) (any, error) {
				var a struct{ View string }
				_ = json.Unmarshal(in, &a)
				return k.desk.Open(ctx, a.View, module.OpenOptions{})
			}},
		kernel.BoundTool{Tool: module.Tool{Name: "desk_layout_load", Description: "layout", Level: module.LevelAct, Input: json.RawMessage(`{"type":"object"}`)}, Module: "desk",
			Call: func(_ context.Context, in json.RawMessage) (any, error) {
				var a struct{ Name string }
				_ = json.Unmarshal(in, &a)
				l, ok := k.desk.layouts[a.Name]
				if !ok {
					return nil, fmt.Errorf("no layout %q", a.Name)
				}
				mode, _ := l.Setup["mode"].(string)
				k.arrange(a.Name, mode)
				return map[string]string{"layout": a.Name}, nil
			}},
	)
	for _, sl := range fx.Slots {
		k.slots = append(k.slots, kernel.BoundSlot{Slot: module.Slot{Name: sl.Name, About: sl.About, Views: sl.Views, Modes: sl.Modes, Tools: sl.Tools}, Module: sl.Module})
	}

	// The app's providers file names the local model server; the runner reads it per turn.
	keyDir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	keyFile := filepath.Join(keyDir, "local.key")
	if err = os.WriteFile(keyFile, []byte("sk-test-replay\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(filepath.Join(k.dataDir, "agent"), 0o700); err != nil {
		t.Fatal(err)
	}
	providers := fmt.Sprintf("providers:\n  local:\n    wire: openai-chat\n    base_url: %s/v1\n    key_ref: file://%s\nuse:\n  chat: {provider: local, model: tiny-model}\n", llm.URL, keyFile)
	if err = os.WriteFile(filepath.Join(k.dataDir, "agent", "providers.yaml"), []byte(providers), 0o600); err != nil {
		t.Fatal(err)
	}

	s, err := NewWith(k, Options{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close(context.Background()) })
	<-s.trained
	if s.wire == nil || s.wire.nanite == nil {
		t.Fatal("the agent did not open on the Nanite wire")
	}

	ctx := module.WithActor(context.Background(), module.ActorOwner)
	for _, r := range fx.Reflexes {
		if _, err := s.callOwnCtx(ctx, "agent_reflex_put", r); err != nil {
			t.Fatalf("reflex %s: %v", r, err)
		}
	}
	for _, raw := range fx.Rules {
		if err := s.router.Put(ctx, mustRule(string(raw))); err != nil {
			t.Fatalf("rule %s: %v", raw, err)
		}
	}
	for _, tr := range fx.Training {
		for range tr.Times {
			s.cls.Correct(tr.Text, tr.Slot)
		}
	}
	return s, k
}

// driveTurn sets the desk and the owner's controls as the turn says, sends it on the
// conversation wire as the app does, and waits for the run to end.
func driveTurn(ctx context.Context, t *testing.T, s *Service, k *replayKernel, conversation string, turn replayTurn) string {
	t.Helper()
	wins := make([]module.Window, 0, len(turn.OpenViews)+1)
	for _, v := range turn.OpenViews {
		mod, _, _ := strings.Cut(v, ".")
		wins = append(wins, module.Window{ID: "w-" + v, View: v, Module: mod, Title: v})
	}
	focus := ""
	if turn.View != "" {
		focus = "w-" + turn.View
		if !slices.ContainsFunc(wins, func(w module.Window) bool { return w.View == turn.View }) {
			wins = append(wins, module.Window{ID: focus, View: turn.View, Module: turn.Module, Title: turn.View})
		}
		for i := range wins {
			if wins[i].View == turn.View && turn.Module != "" {
				wins[i].Module = turn.Module
			}
		}
	}
	k.desk.mu.Lock()
	k.desk.wins, k.desk.focus = wins, focus
	k.desk.mu.Unlock()
	k.arrange(turn.Layout, turn.Mode)

	owner := module.WithActor(ctx, module.ActorOwner)
	if turn.Selector != "" {
		_ = k.cfg.Set(owner, "agent_selector", turn.Selector)
	}
	if turn.Pin != "" {
		raw, _ := json.Marshal(map[string]string{"slot": turn.Pin})
		if _, err := s.callOwnCtx(owner, "context_switch", raw); err != nil {
			t.Fatalf("%s: pin: %v", turn.ID, err)
		}
	}

	msg := chat.Turn{Text: turn.Text}
	if turn.Auto {
		msg.Meta, _ = json.Marshal(map[string]bool{"auto": true})
	}
	receipt, err := s.wire.svc.Submit(ctx, conversation, msg)
	if err != nil {
		t.Fatalf("%s: submit: %v", turn.ID, err)
	}
	deadline := time.Now().Add(30 * time.Second)
	for {
		view, err := s.wire.svc.Conversation(ctx, conversation)
		if err != nil {
			t.Fatal(err)
		}
		if view.ActiveRun == nil {
			return receipt.RunID
		}
		if time.Now().After(deadline) {
			t.Fatalf("%s: the run did not end", turn.ID)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestSteeringReplay(t *testing.T) {
	raw, err := os.ReadFile(replayFixture)
	if err != nil {
		t.Fatal(err)
	}
	var fx replayFixtureFile
	if err = json.Unmarshal(raw, &fx); err != nil {
		t.Fatal(err)
	}
	s, k := replayService(t, fx)
	ctx := context.Background()
	view, err := s.wire.svc.EnsureConversation(ctx, s.wire.agent)
	if err != nil {
		t.Fatal(err)
	}
	texts := map[string]string{}
	var got []replayOutcome
	for _, turn := range fx.Turns {
		texts[turn.ID] = turn.Text
		runID := driveTurn(ctx, t, s, k, view.ConversationID, turn)
		out, oerr := observeTurn(ctx, s, view.ConversationID, runID)
		if oerr != nil {
			t.Fatalf("%s: %v", turn.ID, oerr)
		}
		out.Turn = turn.ID
		got = append(got, out)
	}
	lines := replayLines(got)

	if *updateReplay {
		if err = os.WriteFile(replayGolden, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil { //nolint:gosec // a checked-in test file
			t.Fatal(err)
		}
		t.Logf("wrote %s (%d turns)", replayGolden, len(lines))
		return
	}
	want, err := os.ReadFile(replayGolden)
	if err != nil {
		t.Fatalf("%v (run with -update to write it)", err)
	}
	if diff := replayDiff(strings.Split(strings.TrimRight(string(want), "\n"), "\n"), lines, texts); diff != "" {
		t.Errorf("steering replay differs from %s:\n%s\nIf the change is intended, rewrite it with -update and say why in the PR.", replayGolden, diff)
	}
}

// replayLines is one JSON line per turn, sorted by turn id, with every list normalised so
// a line changes only when a decision does.
func replayLines(outs []replayOutcome) []string {
	lines := make([]string, 0, len(outs))
	for _, o := range outs {
		if o.Slots == nil {
			o.Slots = []string{}
		}
		o.Fired = slices.Compact(slices.Sorted(slices.Values(o.Fired)))
		if o.Fired == nil {
			o.Fired = []string{}
		}
		var b bytes.Buffer
		enc := json.NewEncoder(&b)
		enc.SetEscapeHTML(false)
		_ = enc.Encode(o)
		lines = append(lines, strings.TrimSpace(b.String()))
	}
	slices.Sort(lines) // each line starts with its turn id
	return lines
}

// replayDiff says, turn by turn, where got differs from want; "" when they are equal.
func replayDiff(want, got []string, texts map[string]string) string {
	key := func(line string) string {
		var v struct{ Turn string }
		if json.Unmarshal([]byte(line), &v) != nil || v.Turn == "" {
			return line
		}
		return v.Turn
	}
	index := func(lines []string) map[string]string {
		m := map[string]string{}
		for _, l := range lines {
			if strings.TrimSpace(l) != "" {
				m[key(l)] = l
			}
		}
		return m
	}
	w, g := index(want), index(got)
	ids := make([]string, 0, len(w)+len(g))
	for id := range w {
		ids = append(ids, id)
	}
	for id := range g {
		if _, ok := w[id]; !ok {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	var b strings.Builder
	for _, id := range ids {
		if w[id] == g[id] {
			continue
		}
		fmt.Fprintf(&b, "turn %s (%q):\n", id, texts[id])
		switch {
		case w[id] == "":
			fmt.Fprintf(&b, "  not in the golden file\n  + %s\n", g[id])
			continue
		case g[id] == "":
			fmt.Fprintf(&b, "  not replayed\n  - %s\n", w[id])
			continue
		}
		var wf, gf map[string]json.RawMessage
		_ = json.Unmarshal([]byte(w[id]), &wf)
		_ = json.Unmarshal([]byte(g[id]), &gf)
		for _, f := range []string{"slot", "slots", "why", "routed", "fired"} {
			if string(wf[f]) != string(gf[f]) {
				fmt.Fprintf(&b, "  %s: want %s, got %s\n", f, wf[f], gf[f])
			}
		}
		fmt.Fprintf(&b, "  - %s\n  + %s\n", w[id], g[id])
	}
	return b.String()
}
