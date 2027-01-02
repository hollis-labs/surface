package desk

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/hollis-labs/surface/module"
)

func TestDraftOwnersProtectTheSameWindow(t *testing.T) {
	d, _ := open(t, filepath.Join(t.TempDir(), "s.db"))
	owner, agent := as(module.ActorOwner), as(module.ActorAgent)
	note := mustOpen(owner, t, d, "notes", module.OpenOptions{Args: map[string]any{"path": "first"}})
	report := func(page string, seq uint64, dirty, typing bool) {
		t.Helper()
		r := DraftReport{Page: page, Seq: seq}
		if dirty {
			r.Dirty = []string{note.ID}
		}
		if typing {
			r.Composing = []string{note.ID}
		}
		if _, err := d.Apply(owner, Action{Type: "drafts", Drafts: &r}); err != nil {
			t.Fatal(err)
		}
	}
	report("first", 1, true, false)
	report("second", 1, false, false)
	report("second", 2, true, true)
	if err := d.SetArgs(agent, note.ID, map[string]any{"path": "next"}); !errors.Is(err, ErrHeld) {
		t.Fatalf("expected held update, got %v", err)
	}
	report("first", 2, false, false)
	if _, err := d.Apply(owner, Action{Type: "close", ID: note.ID}); !errors.Is(err, ErrDirty) {
		t.Fatalf("other editor was unprotected: %v", err)
	}
	report("second", 3, false, true)
	if w := d.Snapshot().Wins[0]; w.Dirty || !w.Composing || w.Held == nil || w.Args["path"] != "first" {
		t.Fatalf("lost typing protection: %+v", w)
	}
	report("second", 4, false, false)
	report("second", 2, true, true)
	if w := d.Snapshot().Wins[0]; w.Dirty || w.Composing || w.Held != nil || w.Args["path"] != "next" {
		t.Fatalf("late report or held update: %+v", w)
	}
	if err := d.Close(owner, note.ID); err != nil {
		t.Fatal(err)
	}
}

func TestPageReportsCoexistWithUnscopedActions(t *testing.T) {
	d, _ := open(t, filepath.Join(t.TempDir(), "s.db"))
	owner := as(module.ActorOwner)
	note := mustOpen(owner, t, d, "notes", module.OpenOptions{})
	send := func(a Action) {
		t.Helper()
		if _, err := d.Apply(owner, a); err != nil {
			t.Fatal(err)
		}
	}
	page := Action{Type: "drafts", Drafts: &DraftReport{Page: "first", Seq: 1, Dirty: []string{note.ID}, Panel: true}}
	if _, err := d.Apply(as(module.ActorAgent), page); err == nil {
		t.Fatal("delegate claimed user edits")
	}
	send(page)
	send(Action{Type: "dirty", ID: note.ID})
	send(Action{Type: "composing"})
	if s := d.Snapshot(); !s.Wins[0].Dirty || !s.PanelComposing {
		t.Fatalf("unscoped cleanup cleared page: %+v", s)
	}
	send(Action{Type: "dirty", ID: note.ID, Dirty: true})
	send(Action{Type: "drafts", Drafts: &DraftReport{Page: "first", Seq: 2}})
	if s := d.Snapshot(); !s.Wins[0].Dirty || s.PanelComposing {
		t.Fatalf("page cleanup cleared independent flag: %+v", s)
	}
}
