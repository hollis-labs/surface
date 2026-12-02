// Package modulemetadata checks the optional modules against the public assembly contract.
// Core contract tests use synthetic modules; real module imports belong at this boundary.
package modulemetadata

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/hollis-labs/surface/core"
	"github.com/hollis-labs/surface/module"
	_ "github.com/hollis-labs/manifold-modules/modules/align"
	_ "github.com/hollis-labs/manifold-modules/modules/files"
	_ "github.com/hollis-labs/manifold-modules/modules/frag"
	_ "github.com/hollis-labs/manifold-modules/modules/ops"
	_ "github.com/hollis-labs/manifold-modules/modules/registry"
	_ "github.com/hollis-labs/manifold-modules/modules/tether"
	_ "github.com/hollis-labs/manifold-modules/modules/trackers"
	_ "github.com/hollis-labs/manifold-modules/modules/work"
)

func TestRealModuleReferenceSyntax(t *testing.T) {
	for _, tc := range []struct{ module, kind, ref, hint, id string }{
		{"ops", "ops.workstream", "ops:release-plan", "", "release-plan"},
		{"registry", "registry.record", "registry:project:example", "", "project:example"},
		{"registry", "registry.record", "project:example", "registry", "project:example"},
		{"work", "work.item", "work:portfolio/ab12cd34", "", "portfolio/ab12cd34"},
		{"align", "align.proposal", "align:proposal-1", "", "proposal-1"},
		{"align", "align.droppad", "droppad:pad-1", "", "pad-1"},
		{"trackers", "tracker.list", "tracker:list-1", "", "list-1"},
		{"trackers", "tracker.item", "tracker:item-1", "tracker.item", "item-1"},
		{"frag", "fragments.fragment", "frag:" + strings.Repeat("a", 64), "", strings.Repeat("a", 64)},
		{"tether", "torque.task", "CW-20261201-0001", "", "CW-20261201-0001"},
		{"tether", "torque.plan", "PL-20261201-0001", "", "PL-20261201-0001"},
		{"tether", "tesseract.item", "tesseract:01M4SCJHDM8FV6MDPSDTMZ0X44", "", "01M4SCJHDM8FV6MDPSDTMZ0X44"},
		{"tether", "tesseract.key", "tesseract:project/example#decision", "", "project/example#decision"},
		{"tether", "tether.agent", "msg://agent/team/agt_example001", "", "msg://agent/team/agt_example001"},
		{"tether", "caster.doc", "caster://example/record", "", "caster://example/record"},
		{"files", "path", "/example/report.md", "", "/example/report.md"},
		{"files", "path", "remote:bad", "", "remote:bad"},
		{"tether", "torque.task", "CW-invalid", "", "CW-invalid"},
		{"tether", "caster.doc", "caster://invalid", "", "caster://invalid"},
		{"tether", "tether.agent", "msg://invalid", "", "msg://invalid"},
		{"tether", "tesseract.item", "tesseract:invalid", "", "invalid"},
		{"tether", "tesseract.key", "tesseract:invalid#", "", "invalid#"},
	} {
		t.Run(tc.kind+"/"+tc.ref, func(t *testing.T) {
			m, ok := module.Lookup(tc.module)
			if !ok {
				t.Fatal("module not registered")
			}
			for _, r := range m.Manifest().Refs {
				if r.Kind != tc.kind {
					continue
				}
				if r.Parse == nil {
					t.Fatal("parser missing")
				}
				id, ok := r.Parse(tc.ref, tc.hint)
				if !ok || id != tc.id {
					t.Fatalf("parse=%q %v; want %q", id, ok, tc.id)
				}
				return
			}
			t.Fatal("kind not declared")
		})
	}
}

func TestRealModuleCardCapabilitiesInPublicAssembly(t *testing.T) {
	t.Setenv("SURFACE_AGENT_CONFIG", filepath.Join(t.TempDir(), "absent.json"))
	t.Setenv("SURFACE_AGENTS_DIR", t.TempDir())
	for _, selected := range [][]string{{}, {"ops", "registry", "trackers", "align", "work"}} {
		app, err := core.New(t.Context(), core.Options{Name: "metadata-integration", DataDir: t.TempDir(), Modules: selected})
		if err != nil {
			t.Fatal(err)
		}
		// No Start or external service calls are needed to inspect the assembled tool contract.
		var expected []string
		for _, id := range selected {
			m, _ := module.Lookup(id)
			expected = append(expected, m.Manifest().EntityCards...)
		}
		request := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/tools", nil)
		response := httptest.NewRecorder()
		app.Handler().ServeHTTP(response, request)
		if response.Code != 200 {
			t.Fatalf("tools: %d %s", response.Code, response.Body.String())
		}
		var tools []struct {
			Name  string `json:"name"`
			Input struct {
				Properties map[string]struct {
					Enum []string `json:"enum"`
				} `json:"properties"`
			} `json:"input_schema"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &tools); err != nil {
			t.Fatal(err)
		}
		found := false
		for _, tool := range tools {
			if tool.Name == "card_show" {
				found = true
				kinds := tool.Input.Properties["kind"].Enum
				for _, kind := range expected {
					if !slices.Contains(kinds, kind) {
						t.Errorf("missing %s in %v", kind, kinds)
					}
				}
				if len(selected) == 0 && slices.Contains(kinds, "ops.workstream") {
					t.Fatal("optional kind in core-only assembly")
				}
			}
		}
		if !found {
			t.Fatal("card_show missing")
		}
		if err := app.Stop(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
}

func TestModuleParsersDoNotCompeteForURIsAndTaskIDs(t *testing.T) {
	for _, tc := range []struct{ ref, kind string }{
		{"msg://agent/team/agt_example001", "tether.agent"},
		{"caster://example/record", "caster.doc"},
		{"CW-20261201-0001", "torque.task"},
		{"PL-20261201-0001", "torque.plan"},
		{"tesseract:project/example#decision", "tesseract.key"},
		{"ops:release-plan", "ops.workstream"},
		{"/example/report.md", "path"},
	} {
		var owners []string
		for _, id := range module.Registered() {
			m, _ := module.Lookup(id)
			for _, r := range m.Manifest().Refs {
				if r.Parse == nil {
					continue
				}
				if _, ok := r.Parse(tc.ref, ""); ok {
					owners = append(owners, r.Kind)
				}
			}
		}
		if len(owners) != 1 || owners[0] != tc.kind {
			t.Errorf("%q claimed by %v; want %s", tc.ref, owners, tc.kind)
		}
	}
}
