package contextprofile

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"
)

// ErrPinned refuses deleting a context that a live pin names, unless forced.
var ErrPinned = errors.New("context is pinned; unpin it first or delete with force")

// ScopeConversation is the only pin scope so far: the embedded agent's or a local
// Nanite seat's conversation.
const ScopeConversation = "conversation"

// LifetimeUntilUnpinned is the only pin lifetime so far: stored, it survives a restart.
const LifetimeUntilUnpinned = "until-unpinned"

type Scope struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}

type Lifetime struct {
	Kind string `json:"kind"`
}

// Pin makes a saved context active in a scope. A pin names the context, so an edit of
// the context applies from the next turn.
type Pin struct {
	ID        string   `json:"id"`
	Context   string   `json:"context"`
	Scope     Scope    `json:"scope"`
	Lifetime  Lifetime `json:"lifetime"`
	Origin    string   `json:"origin"`
	CreatedAt string   `json:"created_at"`
}

// Pin pins an existing context to a scope, replacing the scope's earlier pin.
func (s *Store) Pin(ctx context.Context, name string, scope Scope) (Pin, error) {
	if scope.Kind != ScopeConversation || strings.TrimSpace(scope.ID) == "" {
		return Pin{}, fmt.Errorf("%w: scope must be {kind: conversation, id}", ErrInvalid)
	}
	token := make([]byte, 16)
	if _, err := rand.Read(token); err != nil {
		return Pin{}, err
	}
	p := Pin{ID: "pin_" + hex.EncodeToString(token), Context: name, Scope: scope, Lifetime: Lifetime{Kind: LifetimeUntilUnpinned},
		Origin: "owner", CreatedAt: time.Now().UTC().Format(time.RFC3339Nano)}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Pin{}, err
	}
	defer func() { _ = tx.Rollback() }()
	// The write comes first so the existence check runs under the write lock.
	if _, err = tx.ExecContext(ctx, `INSERT INTO agent_context_pins (id, context, scope_kind, scope_id, lifetime, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(scope_kind, scope_id) DO UPDATE SET id = excluded.id, context = excluded.context, lifetime = excluded.lifetime, origin = excluded.origin, created_at = excluded.created_at`,
		p.ID, p.Context, p.Scope.Kind, p.Scope.ID, p.Lifetime.Kind, p.Origin, p.CreatedAt); err != nil {
		return Pin{}, err
	}
	var n int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM agent_contexts WHERE name = ?`, name).Scan(&n); err != nil {
		return Pin{}, err
	}
	if n == 0 {
		return Pin{}, ErrNotFound
	}
	return p, tx.Commit()
}

// Unpin removes a pin by id.
func (s *Store) Unpin(ctx context.Context, id string) error {
	result, err := s.db.ExecContext(ctx, `DELETE FROM agent_context_pins WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n != 1 {
		if err == nil {
			err = fmt.Errorf("%w: no pin %s", ErrNotFound, id)
		}
		return err
	}
	return nil
}

// PinFor is the scope's pin, or nil when it has none.
func (s *Store) PinFor(ctx context.Context, scope Scope) (*Pin, error) {
	p := Pin{Scope: scope}
	err := s.db.QueryRowContext(ctx, `SELECT id, context, lifetime, origin, created_at FROM agent_context_pins WHERE scope_kind = ? AND scope_id = ?`,
		scope.Kind, scope.ID).Scan(&p.ID, &p.Context, &p.Lifetime.Kind, &p.Origin, &p.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// unpinned refuses a pinned context's deletion, or with force removes its pins in the
// same transaction.
func unpinned(ctx context.Context, tx *sql.Tx, name string, force bool) error {
	if force {
		_, err := tx.ExecContext(ctx, `DELETE FROM agent_context_pins WHERE context = ?`, name)
		return err
	}
	var n int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM agent_context_pins WHERE context = ?`, name).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return ErrPinned
	}
	return nil
}
