package scaffolding_test

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSurfaceDeskRendersNoAgentDirectory(t *testing.T) {
	// The desk's main is generated from surface.yaml, and nothing in a desk app reads an agents/
	// directory, so the desk no longer composes Folio's agent-dir layer (Manifold Lead's ruling:
	// no Substrate module passthrough in surface.yaml; an app that needs the resolver adds it as
	// one of its own Surface modules).
	for _, preset := range []string{"surface-desk", "surface-app"} {
		dir := renderSurface(t, preset, map[string]any{"repo_name": "no-agents"})
		for _, gone := range []string{"agents", "internal/agentdir"} {
			if _, err := os.Stat(filepath.Join(dir, gone)); !os.IsNotExist(err) {
				t.Errorf("%s rendered %s", preset, gone)
			}
		}
	}
}
