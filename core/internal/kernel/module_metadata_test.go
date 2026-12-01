package kernel

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"testing"

	"github.com/hollis-labs/surface/module"
)

type metadataModule struct {
	module.Base
	manifest module.Manifest
}

func (m metadataModule) Manifest() module.Manifest { return m.manifest }

func init() {
	resolve := func(_ context.Context, _ module.Host, ids []string) (map[string]module.RefEntity, error) {
		result := map[string]module.RefEntity{}
		for _, id := range ids {
			result[id] = module.RefEntity{Title: "Record " + id}
		}
		return result, nil
	}
	module.Register(metadataModule{manifest: module.Manifest{
		ID: "metadata-fixture", Title: "Records", EntityCards: []string{"records.item"},
		Views: []module.View{{ID: "metadata-fixture", Render: module.Component("fixture/records")}},
		Kinds: []module.Kind{{Kind: "records.item", View: "metadata-fixture"}},
		Refs:  []module.RefKind{{Kind: "records.item", Label: "Record", ID: regexp.MustCompile(`^rec-[0-9]+$`), Parse: module.RefPrefixes("record"), Resolve: resolve}},
	}})
	module.Register(metadataModule{manifest: module.Manifest{ID: "metadata-duplicate", EntityCards: []string{"records.item"}}})
	module.Register(metadataModule{manifest: module.Manifest{ID: "metadata-invalid", EntityCards: []string{"approval"}}})
}

func metadataApp(t *testing.T, modules ...string) *App {
	t.Helper()
	if modules == nil {
		modules = []string{}
	}
	a, err := New(t.Context(), Options{Name: "metadata", DataDir: t.TempDir(), Modules: modules})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(context.Background()) })
	return a
}

func schemaKinds(t *testing.T, a *App, tool string, nested bool) []string {
	t.Helper()
	var input struct {
		Properties map[string]json.RawMessage `json:"properties"`
	}
	if err := json.Unmarshal(findTool(t, a, tool).Input, &input); err != nil {
		t.Fatal(err)
	}
	if nested {
		var questions struct {
			Items struct {
				Properties map[string]json.RawMessage `json:"properties"`
			} `json:"items"`
		}
		if err := json.Unmarshal(input.Properties["questions"], &questions); err != nil {
			t.Fatal(err)
		}
		input.Properties = questions.Items.Properties
	}
	var kind struct {
		Enum []string `json:"enum"`
	}
	if err := json.Unmarshal(input.Properties["kind"], &kind); err != nil {
		t.Fatal(err)
	}
	return kind.Enum
}

func TestSelectedEntityCardsAreAppLocal(t *testing.T) {
	selected := metadataApp(t, "metadata-fixture")
	empty := metadataApp(t)
	for _, a := range []*App{selected, empty} {
		want := a == selected
		for _, tool := range []string{"card_show", "card_ask"} {
			if got := slices.Contains(schemaKinds(t, a, tool, false), "records.item"); got != want {
				t.Fatalf("%s advertised=%v want=%v", tool, got, want)
			}
		}
		if got := slices.Contains(schemaKinds(t, a, "card_ask", true), "records.item"); got != want {
			t.Fatalf("nested kind=%v want=%v", got, want)
		}
		if !a.cards.IsEntityKind("entity") || a.cards.IsEntityKind("records.item") != want {
			t.Fatal("entity capability leaked between apps")
		}
	}
	// The generic envelope resolves a module alias and preserves its canonical open command.
	result, err := findTool(t, selected, "card_show").Call(t.Context(), json.RawMessage(`{"kind":"records.item","payload":{"ref":"record:rec-7"}}`))
	if err != nil {
		t.Fatal(err)
	}
	card, ok, err := selected.cards.Get(t.Context(), result.(map[string]any)["id"].(string))
	if err != nil || !ok {
		t.Fatalf("get card: %v %v", ok, err)
	}
	var payload struct {
		Resolved map[string]struct {
			Kind   string           `json:"kind"`
			ID     string           `json:"id"`
			Entity module.RefEntity `json:"entity"`
		} `json:"resolved"`
	}
	if err := json.Unmarshal(card.Payload, &payload); err != nil {
		t.Fatal(err)
	}
	ref := payload.Resolved["record:rec-7"]
	if ref.Kind != "records.item" || ref.ID != "rec-7" || ref.Entity.Title != "Record rec-7" || ref.Entity.Open == nil || ref.Entity.Open.Command != "surface.open" {
		t.Fatalf("resolved=%+v", ref)
	}
	if _, err := empty.ResolveRefs(t.Context(), "records.item", []string{"rec-7"}); !errors.Is(err, ErrUnknownRefKind) {
		t.Fatalf("unselected resolver: %v", err)
	}
	// Unknown cards still persist for the page's missing-renderer fallback.
	if _, err := empty.cards.Show(t.Context(), module.Card{Kind: "records.item", Payload: json.RawMessage(`{}`)}); err != nil {
		t.Fatal(err)
	}
	if _, err := selected.cards.Show(t.Context(), module.Card{Kind: "records.item", Payload: json.RawMessage(`{}`)}); err == nil {
		t.Fatal("selected alias skipped entity validation")
	}
}

func TestEntityCardDeclarationsRejectCollisionsAndCoreOverrides(t *testing.T) {
	for _, ids := range [][]string{{"metadata-fixture", "metadata-duplicate"}, {"metadata-invalid"}} {
		a, err := New(t.Context(), Options{Name: "invalid", DataDir: t.TempDir(), Modules: ids})
		if err == nil {
			_ = a.Stop(t.Context())
			t.Fatalf("accepted %v", ids)
		}
	}
}

func TestReferenceParsersAndUnknownFallback(t *testing.T) {
	a := metadataApp(t, "metadata-fixture")
	for _, tc := range []struct{ ref, hint, kind, id string }{
		{"record:rec-7", "", "records.item", "rec-7"},
		{"records.item:rec-7", "", "records.item", "rec-7"},
		{"rec-7", "record", "records.item", "rec-7"},
		{"rec-7", "records.item", "records.item", "rec-7"},
		{"record:bad", "", "records.item", "bad"},
		{"anything", "future.item", "future.item", "anything"},
	} {
		k, id := a.parseEntityRef(tc.ref, tc.hint)
		if k != tc.kind || id != tc.id {
			t.Errorf("parse(%q,%q)=(%q,%q)", tc.ref, tc.hint, k, id)
		}
	}
	// Matching an alias never bypasses the kind's canonical ID guard.
	resolved, err := a.ResolveRefs(t.Context(), "records.item", []string{"bad"})
	if err != nil || resolved["bad"] == nil || resolved["bad"].Unavailable == nil || resolved["bad"].Unavailable.Reason != module.RefUnsupported {
		t.Fatalf("invalid ID: %+v %v", resolved, err)
	}
	// Competing bare-ID recognizers never depend on map iteration order.
	original := a.refs["records.item"]
	a.refs["other.item"] = &boundRef{RefKind: module.RefKind{Kind: "other.item", ID: original.ID, Parse: original.Parse}}
	for i := 0; i < 20; i++ {
		if k, id := a.parseEntityRef("record:rec-7", ""); k != "" || id != "record:rec-7" {
			t.Fatalf("ambiguous parse=%q %q", k, id)
		}
	}
}

func TestModuleReferenceRegistrationSurvivesCiteConfigReload(t *testing.T) {
	a := metadataApp(t, "metadata-fixture")
	citeConfigFile(t, a, "repo_shortcuts: [example-org/one]\nmachines: {example: [alias]}\n")
	first := a.CiteConfig()
	if len(first.RepoShortcuts) != 1 || first.RepoShortcuts[0] != "example-org/one" {
		t.Fatalf("caller config: %+v", first)
	}
	citeConfigFile(t, a, "repo_shortcuts: [example-org/two]\npreview_domain: preview.example\n")
	next := a.CiteConfig()
	if len(next.RepoShortcuts) != 1 || next.RepoShortcuts[0] != "example-org/two" || next.PreviewDomain != "preview.example" {
		t.Fatalf("reload: %+v", next)
	}
	if kind, id := a.parseEntityRef("record:rec-7", ""); kind != "records.item" || id != "rec-7" {
		t.Fatalf("parser lost after reload: %s %s", kind, id)
	}
	resolved, err := a.ResolveRefs(t.Context(), "records.item", []string{"rec-7"})
	if err != nil || resolved["rec-7"] == nil {
		t.Fatalf("resolver lost after reload: %+v %v", resolved, err)
	}
	if err := a.Stop(t.Context()); err != nil {
		t.Fatal(err)
	}
	nextApp := metadataApp(t)
	if kind, _ := nextApp.parseEntityRef("record:rec-7", ""); kind == "records.item" {
		t.Fatal("parser survived into an unselected app")
	}
}
