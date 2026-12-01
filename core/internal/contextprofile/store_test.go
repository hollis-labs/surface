package contextprofile

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"reflect"
	"sync"
	"testing"

	"github.com/hollis-labs/libs/agent/steer"
	"github.com/hollis-labs/surface/core/internal/storage"
)

func openStore(t *testing.T) (*Store, *sql.DB) {
	t.Helper()
	db, err := storage.Open(t.Context(), filepath.Join(t.TempDir(), "core.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	s, err := Open(t.Context(), db)
	if err != nil {
		t.Fatal(err)
	}
	return s, db
}

func TestRevisionChecksAndBackupsSurviveReopen(t *testing.T) {
	s, db := openStore(t)
	ctx := t.Context()
	p := steer.Preset{Name: "deep-work", Slots: []string{"engineering"}, Tools: []string{"read"}, ToolsOnly: []string{"read", "write"},
		Knowledge: steer.Knowledge{Refs: []string{"module:engineering"}, TokenBudget: 512}, Skills: []string{"debug"}, Clues: []steer.Clue{{Kind: "view", Value: "editor"}},
		Instructions: "Stay on this task.", Icon: "focus", Color: "blue", Delivery: "focus.digest"}
	first, err := s.Put(ctx, p, "", "create")
	if err != nil {
		t.Fatal(err)
	}
	if first.Revision == "" {
		t.Fatal("no revision returned")
	}
	if _, err = s.Put(ctx, p, "", "overwrite without reading"); !errors.Is(err, ErrConflict) {
		t.Fatalf("unguarded overwrite: %v", err)
	}
	p.Instructions = "Ask before switching tasks."
	second, err := s.Put(ctx, p, first.Revision, "tighten focus")
	if err != nil {
		t.Fatal(err)
	}
	if second.Revision == first.Revision {
		t.Fatal("replacement reused revision")
	}
	if _, err = s.Put(ctx, first.Preset, first.Revision, "stale edit"); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale edit: %v", err)
	}
	if err = s.Delete(ctx, p.Name, first.Revision, "stale delete", false); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale delete: %v", err)
	}
	s, err = Open(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(ctx, p.Name)
	if err != nil || !reflect.DeepEqual(got, second) {
		t.Fatalf("reopened context: %+v, %v", got, err)
	}
	if err = s.Delete(ctx, p.Name, second.Revision, "remove", false); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Get(ctx, p.Name); !errors.Is(err, ErrNotFound) {
		t.Fatalf("deleted record: %v", err)
	}
	backups, err := s.History(ctx, p.Name)
	if err != nil || len(backups) != 2 || !reflect.DeepEqual(backups[0].Record, second) || !reflect.DeepEqual(backups[1].Record, first) {
		t.Fatalf("backups: %+v, %v", backups, err)
	}
	if backups[0].Reason != "remove" || backups[1].Reason != "tighten focus" {
		t.Fatalf("lost backup reasons: %+v", backups)
	}
	third, err := s.Put(ctx, p, "", "restore")
	if err != nil {
		t.Fatal(err)
	}
	if third.Revision == second.Revision {
		t.Fatal("recreation reused revision")
	}
	if err = s.Delete(ctx, p.Name, second.Revision, "old client", false); !errors.Is(err, ErrConflict) {
		t.Fatalf("old token deleted recreated record: %v", err)
	}
}

func TestOnlyOneConcurrentWriterWins(t *testing.T) {
	s, _ := openStore(t)
	first, err := s.Put(t.Context(), steer.Preset{Name: "focus"}, "", "create")
	if err != nil {
		t.Fatal(err)
	}
	start := make(chan struct{})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, text := range []string{"first proposal", "second proposal"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, err := s.Put(context.Background(), steer.Preset{Name: "focus", Instructions: text}, first.Revision, text)
			results <- err
		}()
	}
	close(start)
	wg.Wait()
	close(results)
	wins, conflicts := 0, 0
	for err := range results {
		switch {
		case err == nil:
			wins++
		case errors.Is(err, ErrConflict):
			conflicts++
		default:
			t.Fatal(err)
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatalf("wins %d, conflicts %d", wins, conflicts)
	}
}

func TestFailedReplacementRollsBackBackup(t *testing.T) {
	s, db := openStore(t)
	first, err := s.Put(t.Context(), steer.Preset{Name: "focus"}, "", "create")
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TRIGGER refuse_context_update BEFORE UPDATE ON agent_contexts BEGIN SELECT RAISE(ABORT, 'injected failure'); END`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Put(t.Context(), steer.Preset{Name: "focus", About: "changed"}, first.Revision, "update"); err == nil {
		t.Fatal("expected injected failure")
	}
	got, err := s.Get(t.Context(), "focus")
	if err != nil || !reflect.DeepEqual(got, first) {
		t.Fatalf("failed write changed record: %+v, %v", got, err)
	}
	backups, err := s.History(t.Context(), "focus")
	if err != nil || len(backups) != 0 {
		t.Fatalf("failed write left backup: %+v, %v", backups, err)
	}
}

func TestRejectInvalidDefinitionWithoutWriting(t *testing.T) {
	s, _ := openStore(t)
	for _, p := range []steer.Preset{{Name: "slot.engineering"}, {Name: "focus", ToolsOnly: []string{"read*"}}, {Name: "focus", ToolsOnly: []string{"read?"}}, {Name: "focus", ToolsOnly: []string{"read[ab]"}}, {Name: "focus", ToolsOnly: []string{" "}}, {Name: "../escape"}, {Name: "focus", Knowledge: steer.Knowledge{TokenBudget: -1}}, {Name: "focus", Clues: []steer.Clue{{Kind: "auto", Value: "yes"}}}} {
		if _, err := s.Put(t.Context(), p, "", "create"); !errors.Is(err, ErrInvalid) {
			t.Fatalf("invalid preset accepted: %+v, %v", p, err)
		}
	}
	if _, err := s.Put(t.Context(), steer.Preset{Name: "focus"}, "", " "); !errors.Is(err, ErrInvalid) {
		t.Fatalf("missing reason accepted: %v", err)
	}
	got, err := s.List(t.Context())
	if err != nil || len(got) != 0 {
		t.Fatalf("invalid write persisted: %+v, %v", got, err)
	}
}
