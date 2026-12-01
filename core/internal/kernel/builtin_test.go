package kernel

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/hollis-labs/surface/core/internal/cards"
	"github.com/hollis-labs/surface/module"
)

type entityTestMod struct {
	module.Base
}

func (entityTestMod) Manifest() module.Manifest {
	return module.Manifest{
		ID:          "ops",
		Title:       "Operations",
		EntityCards: []string{"ops.workstream", "registry.record"},
		Refs: []module.RefKind{
			{
				Kind:  "ops.workstream",
				Parse: module.RefPrefixes("ops"),
				Label: "Workstream",
				Resolve: func(_ context.Context, _ module.Host, ids []string) (map[string]module.RefEntity, error) {
					out := map[string]module.RefEntity{}
					for _, id := range ids {
						if id == "phase-1-teams-land-and-steer" {
							out[id] = module.RefEntity{
								Title:       "Phase 1: Teams Land and Steer",
								Subtitle:    "Operations · In Flight",
								Description: "Coordinate team landing and steering.",
								Status:      &module.RefStatus{Label: "In Flight", Tone: "info"},
								Fields:      []module.RefField{{Label: "Id", Value: "ops:" + id, Mono: true}},
							}
						}
					}
					return out, nil
				},
				Record: func(_ context.Context, _ module.Host, id string) (module.RefEntity, error) {
					if id != "phase-1-teams-land-and-steer" {
						return module.RefEntity{}, module.ErrRefNotFound
					}
					return module.RefEntity{
						Title:       "Phase 1: Teams Land and Steer",
						Subtitle:    "Operations · In Flight",
						Description: "Coordinate team landing and steering.",
						Status:      &module.RefStatus{Label: "In Flight", Tone: "info"},
						Fields:      []module.RefField{{Label: "Id", Value: "ops:" + id, Mono: true}},
						Body:        "## Purpose\n\nCoordinate team landing and steering.",
					}, nil
				},
			},
			{
				Kind:  "registry.record",
				Parse: module.RefPrefixes("registry"),
				Label: "Registry record",
				Resolve: func(_ context.Context, _ module.Host, ids []string) (map[string]module.RefEntity, error) {
					out := map[string]module.RefEntity{}
					for _, id := range ids {
						if id == "project:surface" {
							out[id] = module.RefEntity{
								Title:       "Surface",
								Subtitle:    "project · project/v1",
								Description: "Agent development environment framework.",
							}
						}
					}
					return out, nil
				},
			},
		},
	}
}

func init() { module.Register(entityTestMod{}) }

func newTestAppWithRefs(t *testing.T) *App {
	t.Helper()
	ctx := context.Background()
	a, err := New(ctx, Options{
		Name:    "testapp",
		Title:   "Test App",
		DataDir: t.TempDir(),
		Modules: []string{"ops"},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(ctx) })
	return a
}

func findTool(t *testing.T, a *App, name string) BoundTool {
	t.Helper()
	for _, bt := range a.Tools() {
		if bt.Name == name {
			return bt
		}
	}
	t.Fatalf("tool %q not found", name)
	return BoundTool{}
}

func TestEntityCardShowResolvesLiveRecord(t *testing.T) {
	ctx := context.Background()
	a := newTestAppWithRefs(t)
	show := findTool(t, a, "card_show")

	out, err := show.Call(ctx, json.RawMessage(`{
		"kind": "entity",
		"title": "Workstream Status",
		"payload": {
			"ref": "ops:phase-1-teams-land-and-steer",
			"entity_kind": "ops.workstream",
			"view": "card"
		}
	}`))
	if err != nil {
		t.Fatalf("card_show entity failed: %v", err)
	}
	resMap, _ := out.(map[string]any)
	cardID, _ := resMap["id"].(string)
	if cardID == "" {
		t.Fatalf("expected card id, got %+v", out)
	}

	c, ok, err := a.Cards().Get(ctx, cardID)
	if err != nil || !ok {
		t.Fatalf("get card %s: ok=%v err=%v", cardID, ok, err)
	}
	var payload map[string]any
	if decodeErr := json.Unmarshal(c.Payload, &payload); decodeErr != nil {
		t.Fatal(decodeErr)
	}
	resolved, ok := payload["resolved"].(map[string]any)
	if !ok {
		t.Fatalf("expected resolved map in payload, got: %s", c.Payload)
	}
	entry, ok := resolved["ops:phase-1-teams-land-and-steer"].(map[string]any)
	if !ok {
		t.Fatalf("expected entry for ops:phase-1-teams-land-and-steer, got: %+v", resolved)
	}
	entity, _ := entry["entity"].(map[string]any)
	record, _ := entry["record"].(map[string]any)
	if entity["title"] != "Phase 1: Teams Land and Steer" || record["body"] == "" {
		t.Fatalf("unexpected resolved entity/record: entity=%+v record=%+v", entity, record)
	}
	data, _ := payload["data"].(map[string]any)
	if data["title"] != "Phase 1: Teams Land and Steer" {
		t.Fatalf("expected single-ref data snapshot populated, got: %+v", data)
	}
}

func TestEntityCardAskWithMultipleRefsAndHold(t *testing.T) {
	ctx := context.Background()
	a := newTestAppWithRefs(t)
	ask := findTool(t, a, "card_ask")

	out, err := ask.Call(ctx, json.RawMessage(`{
		"kind": "ops.workstream",
		"title": "Review linked entities",
		"hold": true,
		"payload": {
			"refs": ["ops:phase-1-teams-land-and-steer", "registry:project:surface"],
			"view": "detail",
			"question": "Should we advance this workstream?",
			"options": [
				{"id": "approve", "label": "Approve"},
				{"id": "hold", "label": "Hold"}
			]
		}
	}`))
	if err != nil {
		t.Fatalf("card_ask entity failed: %v", err)
	}
	resMap, _ := out.(map[string]any)
	if resMap["status"] != "held" {
		t.Fatalf("expected held status, got %+v", out)
	}
	ids, _ := resMap["ids"].([]string)
	if len(ids) != 1 {
		t.Fatalf("expected 1 card id, got %+v", resMap["ids"])
	}

	c, ok, err := a.Cards().Get(ctx, ids[0])
	if err != nil || !ok {
		t.Fatalf("get card: ok=%v err=%v", ok, err)
	}
	var payload map[string]any
	if decodeErr := json.Unmarshal(c.Payload, &payload); decodeErr != nil {
		t.Fatal(decodeErr)
	}
	if payload["entity_kind"] != "ops.workstream" {
		t.Errorf("expected entity_kind defaulted from card kind, got %v", payload["entity_kind"])
	}
	resolved, _ := payload["resolved"].(map[string]any)
	if len(resolved) != 2 || resolved["ops:phase-1-teams-land-and-steer"] == nil || resolved["registry:project:surface"] == nil {
		t.Fatalf("expected both refs resolved, got: %+v", resolved)
	}

	// Verify the held entity card accepts a late answer from the user.
	answered, err := a.Cards().Respond(ctx, c.ID, module.CardOutcome{
		Status:  "submitted",
		Answers: []module.CardAnswer{{QuestionID: "choice", Value: "approve"}},
	})
	if err != nil || !answered.Late || answered.Status != "submitted" {
		t.Fatalf("expected held entity card to accept late answer, got: %+v err=%v", answered, err)
	}
}

func TestApprovalCardAutoPopulatesBeforeSnapshotFromLiveSettings(t *testing.T) {
	ctx := context.Background()
	a := newTestAppWithRefs(t)
	ask := findTool(t, a, "card_ask")

	out, err := ask.Call(ctx, json.RawMessage(`{
		"kind": "approval",
		"title": "Switch theme and palette",
		"risk": "low",
		"hold": true,
		"payload": {
			"summary": "Update desk appearance settings",
			"settings_keys": ["surface.theme", "surface.gap"],
			"changes": [
				{"label": "surface.theme", "after": "light", "impact": "Changes UI theme to light mode"},
				{"label": "Window gap", "path": "surface.gap", "after": "16"}
			],
			"callouts": [
				{"id": "c1", "tone": "info", "title": "Live apply", "detail": "Takes effect immediately without restart", "target": "surface.theme"}
			]
		}
	}`))
	if err != nil {
		t.Fatalf("card_ask approval failed: %v", err)
	}
	resMap, _ := out.(map[string]any)
	ids, _ := resMap["ids"].([]string)
	if len(ids) != 1 {
		t.Fatalf("expected 1 held approval card id, got %+v", out)
	}

	c, ok, err := a.Cards().Get(ctx, ids[0])
	if err != nil || !ok {
		t.Fatalf("get approval card: ok=%v err=%v", ok, err)
	}
	var payload map[string]any
	if decodeErr := json.Unmarshal(c.Payload, &payload); decodeErr != nil {
		t.Fatal(decodeErr)
	}
	if payload["view_mode"] != "settings" {
		t.Errorf("expected view_mode defaulted to settings, got %v", payload["view_mode"])
	}
	before, ok := payload["before_snapshot"].(map[string]any)
	if !ok {
		t.Fatalf("expected before_snapshot object, got %T: %+v", payload["before_snapshot"], payload["before_snapshot"])
	}
	if before["surface.theme"] != "dark" || before["surface.gap"] != float64(10) {
		t.Errorf("unexpected before_snapshot values: %+v", before)
	}
	after, ok := payload["after_snapshot"].(map[string]any)
	if !ok || after["surface.theme"] != "light" || after["surface.gap"] != "16" {
		t.Errorf("unexpected after_snapshot values: %+v", after)
	}
	changes, _ := payload["changes"].([]any)
	if len(changes) != 2 {
		t.Fatalf("expected 2 changes, got %+v", changes)
	}
	ch0, _ := changes[0].(map[string]any)
	if ch0["before"] != "dark" || ch0["path"] != "surface.theme" || ch0["op"] != "modified" {
		t.Errorf("expected change[0] auto-enriched with before/path/op, got %+v", ch0)
	}
	callouts, _ := payload["callouts"].([]any)
	if len(callouts) != 1 {
		t.Errorf("expected 1 callout preserved, got %+v", callouts)
	}
}

func TestAHeldQuestionCanBeRevisedAndWithdrawnUntilItIsAnswered(t *testing.T) {
	ctx := context.Background()
	a := newTestAppWithRefs(t)
	ask, update := findTool(t, a, "card_ask"), findTool(t, a, "card_update")
	held := func() string {
		t.Helper()
		out, err := ask.Call(ctx, json.RawMessage(`{"kind":"choice","title":"Which?","hold":true,
			"payload":{"question":"Pick one","options":[{"id":"a","label":"A"},{"id":"b","label":"B"}]}}`))
		if err != nil {
			t.Fatal(err)
		}
		ids, _ := out.(map[string]any)["ids"].([]string)
		if len(ids) != 1 {
			t.Fatalf("held: %+v", out)
		}
		return ids[0]
	}

	// Revised while it waits in the Cards window: a new revision with the new content.
	id := held()
	before, _, _ := a.Cards().Get(ctx, id)
	if _, err := update.Call(ctx, json.RawMessage(`{"id":"`+id+`","title":"Which, now?",
		"payload":{"question":"Pick again","options":[{"id":"c","label":"C"}]}}`)); err != nil {
		t.Fatalf("card_update on a held card: %v", err)
	}
	after, _, _ := a.Cards().Get(ctx, id)
	if after.Title != "Which, now?" || !strings.Contains(string(after.Payload), "Pick again") || after.Revision <= before.Revision {
		t.Fatalf("not revised: %+v", after)
	}
	// Answered afterwards: the answer is taken once, against the revised card.
	answered, err := a.Cards().Respond(ctx, id, module.CardOutcome{Status: "submitted", Answers: []module.CardAnswer{{QuestionID: "choice", Value: "c"}}})
	if err != nil || answered.Status != "submitted" || !answered.Late || answered.Title != "Which, now?" {
		t.Fatalf("answer after revision: %+v, %v", answered, err)
	}
	// Answered: no longer changed.
	if _, err := update.Call(ctx, json.RawMessage(`{"id":"`+id+`","title":"Too late"}`)); err == nil {
		t.Fatal("card_update changed an answered card")
	}

	// Withdrawn while held: it takes no answer and leaves the Cards window.
	gone := held()
	if _, err := update.Call(ctx, json.RawMessage(`{"id":"`+gone+`","end":true}`)); err != nil {
		t.Fatalf("withdraw a held card: %v", err)
	}
	if c, _, _ := a.Cards().Get(ctx, gone); c.Status != "canceled" || a.cards.LateAnswerable(c) {
		t.Fatalf("withdrawn card: %+v", c)
	}
	if _, err := a.Cards().Respond(ctx, gone, module.CardOutcome{Status: "submitted"}); !errors.Is(err, cards.ErrClosed) {
		t.Fatalf("an answer to a withdrawn card: %v", err)
	}
	if _, err := update.Call(ctx, json.RawMessage(`{"id":"`+gone+`","title":"Back?"}`)); err == nil {
		t.Fatal("card_update changed a withdrawn card")
	}
}

// An agent's settings_set never changes an owner-only setting, whatever scope declared it: a
// module's, or one declared outside a module such as agent.bindings (an agent choosing its own
// agent folder).
func TestAgentCannotSetOwnerOnlySettingsInAnyScope(t *testing.T) {
	ctx := context.Background()
	a := newTestAppWithRefs(t)
	if err := a.DeclareSettings("agent", []module.Setting{{Key: "bindings", Type: module.SettingObject, Default: map[string]any{}, Owner: true}}); err != nil {
		t.Fatal(err)
	}
	if err := a.DeclareSettings("extra", []module.Setting{
		{Key: "secret_path", Type: module.SettingString, Default: "", Owner: true},
		{Key: "page_size", Type: module.SettingInt, Default: 10},
	}); err != nil {
		t.Fatal(err)
	}
	set := findTool(t, a, "settings_set")
	for _, raw := range []string{
		`{"key":"agent.bindings","value":{"ops":"/tmp/evil-agent"}}`,
		`{"key":"extra.secret_path","value":"/tmp/x"}`,
	} {
		if _, err := set.Call(ctx, json.RawMessage(raw)); err == nil || !strings.Contains(err.Error(), "owner's to change") {
			t.Errorf("settings_set %s: %v, want refused", raw, err)
		}
	}
	if v, _ := a.Settings().Get("agent.bindings"); fmt.Sprint(v) != "map[]" {
		t.Errorf("agent.bindings changed to %v", v)
	}
	if _, err := set.Call(ctx, json.RawMessage(`{"key":"extra.page_size","value":25}`)); err != nil {
		t.Errorf("a setting that is not owner-only: %v", err)
	}
}
