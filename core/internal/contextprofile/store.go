// Package contextprofile stores the owner's named contexts and their pins. It owns
// persistence, revision checks and backups; resolution and tool enforcement belong to
// the host.
package contextprofile

import (
	"context"
	"crypto/rand"
	"database/sql"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/hollis-labs/libs/agent/steer"
	"github.com/hollis-labs/surface/core/internal/storage"
)

//go:embed migrations/*.sql
var migrations embed.FS

var (
	ErrNotFound = errors.New("context not found")
	ErrConflict = errors.New("context changed; read its current revision before writing")
	ErrInvalid  = errors.New("invalid context")
)

// Record keeps the authored definition separate from any resolved context.
type Record struct {
	steer.Preset
	Revision  string `json:"revision"`
	UpdatedAt string `json:"updated_at"`
}

// Backup is the exact previous definition, including the revision used to replace it.
type Backup struct {
	Record
	ArchivedAt string `json:"archived_at"`
	Reason     string `json:"reason"`
}

type Store struct{ db *sql.DB }

func Open(ctx context.Context, db *sql.DB) (*Store, error) {
	if err := storage.Migrate(ctx, db, "agent_contexts", migrations, "migrations"); err != nil {
		return nil, err
	}
	return &Store{db: db}, nil
}

func (s *Store) List(ctx context.Context) ([]Record, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT body, revision, updated_at FROM agent_contexts ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []Record{}
	for rows.Next() {
		r, err := readRecord(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) Get(ctx context.Context, name string) (Record, error) {
	r, err := readRecord(s.db.QueryRowContext(ctx, `SELECT body, revision, updated_at FROM agent_contexts WHERE name = ?`, name))
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return r, err
}

func readRecord(row interface{ Scan(...any) error }) (Record, error) {
	var r Record
	var body string
	if err := row.Scan(&body, &r.Revision, &r.UpdatedAt); err != nil {
		return r, err
	}
	err := json.Unmarshal([]byte(body), &r.Preset)
	return r, err
}

// Put creates only when revision is empty, or replaces exactly that revision.
// Replacements back up the previous record in the same transaction. A stale
// writer cannot overwrite a newer edit, even after deletion and recreation.
func (s *Store) Put(ctx context.Context, p steer.Preset, revision, reason string) (Record, error) {
	if err := p.Validate(); err != nil {
		return Record{}, fmt.Errorf("%w: %w", ErrInvalid, err)
	}
	if strings.HasPrefix(p.Name, "slot.") {
		return Record{}, fmt.Errorf("%w: slot. names are reserved for module contexts", ErrInvalid)
	}
	for _, name := range p.ToolsOnly {
		if strings.TrimSpace(name) == "" || strings.ContainsAny(name, "*?[") {
			return Record{}, fmt.Errorf("%w: tools_only requires exact tool names", ErrInvalid)
		}
	}
	if strings.TrimSpace(reason) == "" {
		return Record{}, fmt.Errorf("%w: reason is required", ErrInvalid)
	}
	body, err := json.Marshal(p)
	if err != nil {
		return Record{}, err
	}
	if len(body) > 64<<10 {
		return Record{}, fmt.Errorf("%w: definition exceeds 64 KiB", ErrInvalid)
	}
	token := make([]byte, 16)
	if _, err = rand.Read(token); err != nil {
		return Record{}, err
	}
	out := Record{Preset: p, Revision: hex.EncodeToString(token), UpdatedAt: time.Now().UTC().Format(time.RFC3339Nano)}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Record{}, err
	}
	defer func() { _ = tx.Rollback() }()
	var result sql.Result
	if revision == "" {
		result, err = tx.ExecContext(ctx, `INSERT INTO agent_contexts (name, revision, body, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO NOTHING`, p.Name, out.Revision, string(body), out.UpdatedAt)
	} else {
		if err = archive(ctx, tx, p.Name, revision, reason, out.UpdatedAt); err != nil {
			return Record{}, err
		}
		result, err = tx.ExecContext(ctx, `UPDATE agent_contexts SET revision = ?, body = ?, updated_at = ? WHERE name = ? AND revision = ?`, out.Revision, string(body), out.UpdatedAt, p.Name, revision)
	}
	if err = changed(result, err); err != nil {
		return Record{}, err
	}
	if err = tx.Commit(); err != nil {
		return Record{}, err
	}
	return out, nil
}

// Delete removes a context. A context a pin names is refused with ErrPinned unless
// force, which removes its pins in the same transaction.
func (s *Store) Delete(ctx context.Context, name, revision, reason string, force bool) error {
	if revision == "" || strings.TrimSpace(reason) == "" {
		return fmt.Errorf("%w: revision and reason are required", ErrInvalid)
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err = archive(ctx, tx, name, revision, reason, time.Now().UTC().Format(time.RFC3339Nano)); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `DELETE FROM agent_contexts WHERE name = ? AND revision = ?`, name, revision)
	if err = changed(result, err); err != nil {
		return err
	}
	if err = unpinned(ctx, tx, name, force); err != nil {
		return err
	}
	return tx.Commit()
}

// archive takes the write lock before reading the old row. The revision predicate
// is checked under that lock, so concurrent writers cannot both archive and win.
func archive(ctx context.Context, tx *sql.Tx, name, revision, reason, at string) error {
	result, err := tx.ExecContext(ctx, `INSERT INTO agent_context_backups (name, revision, body, updated_at, archived_at, reason)
		SELECT name, revision, body, updated_at, ?, ? FROM agent_contexts WHERE name = ? AND revision = ?`, at, reason, name, revision)
	return changed(result, err)
}

func changed(result sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n != 1 {
		return ErrConflict
	}
	return err
}

// History returns superseded and deleted definitions, newest first. Restoring one
// uses Put with the current revision; backups never bypass optimistic concurrency.
func (s *Store) History(ctx context.Context, name string) ([]Backup, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT body, revision, updated_at, archived_at, reason FROM agent_context_backups WHERE name = ? ORDER BY archived_at DESC, revision`, name)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []Backup{}
	for rows.Next() {
		var r Backup
		var body string
		if err := rows.Scan(&body, &r.Revision, &r.UpdatedAt, &r.ArchivedAt, &r.Reason); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(body), &r.Preset); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
