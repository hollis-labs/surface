package modules_test

import (
	"testing"

	_ "github.com/hollis-labs/manifold-modules/modules/workflows"
)

func TestWorkflowSamplesRemainDeveloperOnlyAndOpenable(t *testing.T) {
	srv := boot(t, "workflows")
	var app struct {
		Views []map[string]any `json:"views"`
	}
	if code := do(t, srv, "GET", "/api/app", "", &app); code != 200 {
		t.Fatalf("GET /api/app: %d", code)
	}
	var sample map[string]any
	for _, view := range app.Views {
		if view["id"] == "surface.workflows" {
			sample = view
		}
	}
	if sample["module"] != "workflows" || sample["dev_only"] != true || sample["menu"] != true || sample["title"] != "Workflow samples" {
		t.Fatalf("workflow samples manifest: %v", sample)
	}
	var out map[string]any
	if code := do(t, srv, "POST", "/api/commands/open.surface.workflows", `{}`, &out); code >= 400 {
		t.Fatalf("open.surface.workflows: %d %v", code, out)
	}
}
