package api

import (
	"encoding/json"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	"github.com/hollis-labs/surface/module"
)

// mcpWriteWindow is operator configuration, captured when the HTTP handler starts.
// It creates no grant; expiration is checked on every call, including long-lived sessions.
// Lists are exact names, never globs. LevelWrite alone is not a safety classification:
// the operator must select tools whose effects are covered by the assignment.
type mcpWriteWindow struct {
	ExpiresAt time.Time `json:"expires_at"`
	Callers   []string  `json:"callers"`
	Tools     []string  `json:"tools"`
}

func parseMCPWriteWindow(raw string) (mcpWriteWindow, error) {
	var w mcpWriteWindow
	if strings.TrimSpace(raw) == "" {
		return w, nil
	}
	d := json.NewDecoder(strings.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(&w); err != nil {
		return mcpWriteWindow{}, err
	}
	if err := d.Decode(new(any)); err != io.EOF {
		return mcpWriteWindow{}, fmt.Errorf("expected one JSON object")
	}
	if w.ExpiresAt.IsZero() || len(w.Callers) == 0 || len(w.Tools) == 0 {
		return mcpWriteWindow{}, fmt.Errorf("expires_at, callers and tools are required")
	}
	for _, name := range append(append([]string{}, w.Callers...), w.Tools...) {
		if strings.TrimSpace(name) != name || name == "" || strings.ContainsAny(name, "*?[]") {
			return mcpWriteWindow{}, fmt.Errorf("callers and tools must be nonempty exact names without wildcards")
		}
	}
	return w, nil
}

func (w mcpWriteWindow) allows(caller string, t module.Tool, now time.Time) bool {
	return caller != "" && t.Level == module.LevelWrite && now.Before(w.ExpiresAt) &&
		slices.Contains(w.Callers, caller) && slices.Contains(w.Tools, t.Name)
}
