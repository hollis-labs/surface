package kernel

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// corpusServerCase is one written reference in the Cite detection corpus (web/src/cite/corpus.json)
// and what the server's reference parser must make of it.
type corpusServerCase struct {
	Ref    string `json:"ref"`
	Kind   string `json:"kind"`
	ID     string `json:"id"`
	Status string `json:"status"`
	Reason string `json:"reason"`
}

func loadCorpusServer(t *testing.T) []corpusServerCase {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "web", "src", "cite", "corpus.json"))
	if err != nil {
		t.Fatal(err)
	}
	var c struct {
		Server []corpusServerCase `json:"server"`
	}
	if err := json.Unmarshal(raw, &c); err != nil {
		t.Fatal(err)
	}
	if len(c.Server) == 0 {
		t.Fatal("the corpus has no server cases")
	}
	return c.Server
}

// The core's own kinds (pull requests, commits, artifacts and live previews) parse the corpus's
// written references. Module kinds are checked in the collection, which holds their parsers;
// here they are only required not to be claimed by a core kind.
func TestCiteCorpusServerParse(t *testing.T) {
	a := metadataApp(t)
	ran, skipped, todo := 0, 0, 0
	for _, tc := range loadCorpusServer(t) {
		if tc.Status == "after-cite-4" {
			todo++
			continue
		}
		_, core := a.refs[tc.Kind]
		if tc.Kind != "" && !core {
			// A module's kind: no core kind may claim it.
			if k, _ := a.parseEntityRef(tc.Ref, ""); k != "" {
				t.Errorf("%q: a core kind %q claims a module reference", tc.Ref, k)
			}
			skipped++
			continue
		}
		ran++
		kind, id := a.parseEntityRef(tc.Ref, "")
		if kind != "" {
			id = a.refs[kind].canonical(t.Context(), id)
		}
		if kind != tc.Kind || (tc.Kind != "" && id != tc.ID) {
			t.Errorf("%q: parsed as (%q, %q), want (%q, %q)", tc.Ref, kind, id, tc.Kind, tc.ID)
		}
	}
	t.Logf("core kinds: %d cases run, %d module cases left to the collection, %d after Cite 4", ran, skipped, todo)
}
