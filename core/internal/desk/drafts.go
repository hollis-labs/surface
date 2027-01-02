package desk

import (
	"errors"
	"slices"
	"time"
)

// DraftReport replaces just one browser document's contribution. Entire sets
// let overlapping requests arrive out of order without losing another window.
// Page is an opaque, per-document label, never a source of actor authority.
type DraftReport struct {
	Page      string   `json:"page"`
	Seq       uint64   `json:"seq"`
	Dirty     []string `json:"dirty,omitempty"`
	Composing []string `json:"composing,omitempty"`
	Panel     bool     `json:"panel,omitempty"`
}

type pageDrafts struct {
	DraftReport
	updated time.Time
}

// Only retain empty reports long enough to ignore late requests. Never time
// out a live draft: a hidden page can stay suspended indefinitely.
const lateDraftReportWindow = 5 * time.Minute

func (d *Desk) reportDrafts(a Action) (bool, error) {
	r := a.Drafts
	if a.Actor.Delegate() || r == nil || r.Page == "" || r.Seq == 0 {
		return false, errors.New("desk: draft reports require an owner page and sequence")
	}
	if r.Seq <= d.pages[r.Page].Seq {
		return false, nil
	}
	if d.pages == nil {
		d.pages = make(map[string]pageDrafts)
	}
	// Keep only existing window IDs. Neither page identities nor sequences
	// belong in persisted state, the event stream or a module's snapshot.
	report := pageDrafts{DraftReport: DraftReport{Page: r.Page, Seq: r.Seq, Panel: r.Panel}, updated: time.Now()}
	changed := false
	for i := range d.st.Wins {
		w := &d.st.Wins[i]
		if slices.Contains(r.Dirty, w.ID) {
			report.Dirty = append(report.Dirty, w.ID)
			if !w.Kept {
				w.Kept = true
				changed = true
			}
		}
		if slices.Contains(r.Composing, w.ID) {
			report.Composing = append(report.Composing, w.ID)
		}
	}
	d.pages[r.Page] = report
	return d.refreshDrafts() || changed, nil
}

// Compute the union before releasing held updates. A page can finish typing
// and stage a draft in the same report, or another page can still be editing.
func (d *Desk) refreshDrafts() bool {
	panel := d.unscopedPanel
	dirty, composing := map[string]bool{}, map[string]bool{}
	for page, r := range d.pages {
		if !r.Panel && len(r.Dirty) == 0 && len(r.Composing) == 0 && time.Since(r.updated) > lateDraftReportWindow {
			delete(d.pages, page)
			continue
		}
		panel = panel || r.Panel
		for _, id := range r.Dirty {
			dirty[id] = true
		}
		for _, id := range r.Composing {
			composing[id] = true
		}
	}
	changed := d.st.PanelComposing != panel
	d.st.PanelComposing = panel
	for i := range d.st.Wins {
		w := &d.st.Wins[i]
		unsaved := dirty[w.ID] || w.unscopedDirty
		typing := composing[w.ID] || w.unscopedComposing
		if w.Dirty != unsaved || w.Composing != typing {
			w.Dirty, w.Composing = unsaved, typing
			d.applyHeld(i)
			changed = true
		}
	}
	return changed
}

// Keep the last sequence for ordering while dropping references to windows
// removed from the desk, even if a departing page never sends another report.
func (d *Desk) pruneDrafts() {
	closed := func(id string) bool { return d.find(id) < 0 }
	for page, r := range d.pages {
		r.Dirty = slices.DeleteFunc(r.Dirty, closed)
		r.Composing = slices.DeleteFunc(r.Composing, closed)
		d.pages[page] = r
	}
}
