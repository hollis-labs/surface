package contextprofile

import (
	"errors"
	"testing"

	"github.com/hollis-labs/libs/agent/steer"
)

func TestPinsSurviveReopenReplaceAndBlockDeletion(t *testing.T) {
	s, db := openStore(t)
	ctx := t.Context()
	conv := Scope{Kind: ScopeConversation, ID: "conv_1"}
	if _, err := s.Pin(ctx, "missing", conv); !errors.Is(err, ErrNotFound) {
		t.Fatalf("pinned a missing context: %v", err)
	}
	if p, err := s.PinFor(ctx, conv); err != nil || p != nil {
		t.Fatalf("a refused pin was kept: %+v, %v", p, err)
	}
	if _, err := s.Pin(ctx, "focus", Scope{Kind: "desk", ID: "d"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("desk scope accepted: %v", err)
	}
	focus, err := s.Put(ctx, steer.Preset{Name: "focus", ToolsOnly: []string{"read"}}, "", "create")
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.Put(ctx, steer.Preset{Name: "other"}, "", "create")
	if err != nil {
		t.Fatal(err)
	}
	first, err := s.Pin(ctx, "focus", conv)
	if err != nil || first.Lifetime.Kind != LifetimeUntilUnpinned || first.Origin != "owner" {
		t.Fatalf("pin %+v, %v", first, err)
	}
	second, err := s.Pin(ctx, "other", conv)
	if err != nil || second.ID == first.ID {
		t.Fatalf("replacement %+v, %v", second, err)
	}

	reopened, err := Open(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	got, err := reopened.PinFor(ctx, conv)
	if err != nil || got == nil || *got != second {
		t.Fatalf("after reopen %+v, %v (want %+v)", got, err, second)
	}
	if err = reopened.Delete(ctx, "other", other.Revision, "remove", false); !errors.Is(err, ErrPinned) {
		t.Fatalf("deleted a pinned context: %v", err)
	}
	if _, err = reopened.Get(ctx, "other"); err != nil {
		t.Fatalf("a refused delete removed the context: %v", err)
	}
	if err = reopened.Delete(ctx, "focus", focus.Revision, "unpinned one", false); err != nil {
		t.Fatalf("an unpinned context: %v", err)
	}
	if err = reopened.Delete(ctx, "other", other.Revision, "remove", true); err != nil {
		t.Fatal(err)
	}
	if got, err = reopened.PinFor(ctx, conv); err != nil || got != nil {
		t.Fatalf("force left the pin: %+v, %v", got, err)
	}
	if err = reopened.Unpin(ctx, second.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unpin of a removed pin: %v", err)
	}
}
