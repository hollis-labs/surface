package module

import (
	"context"
	"errors"
)

// PlacesEventTopic is published on Host.Events() whenever a place is added or removed.
// Its data is a map with "action" ("added" | "removed") and "id".
const PlacesEventTopic = "places.changed"

// Place is a named root directory on this machine or on another host reached over ssh.
// Modules read and write inside places through Places so local and remote folders share
// one registry, one symlink/containment guard, and one credential denylist.
type Place struct {
	// ID is a short slug ("home", "work-notes", "box-docs").
	ID   string `json:"id"`
	Name string `json:"name"`
	// Path is the absolute folder path (or "~" / "~/..." on a remote host).
	Path string `json:"path"`
	// Host is an ssh destination (a Host alias from ssh config or user@host) for a remote
	// place, or empty for a local folder.
	Host string `json:"host,omitempty"`
	// Remote is true when Host is non-empty.
	Remote bool `json:"remote,omitempty"`
	// Created is when the place was added (RFC 3339).
	Created string `json:"created,omitempty"`
}

// PlaceAdd describes a place to register.
type PlaceAdd struct {
	// ID is an optional slug; when empty, one is derived from Name (or Path/Host).
	ID string `json:"id,omitempty"`
	// Name is the display name; when empty, one is derived from Path (or Host:Path).
	Name string `json:"name,omitempty"`
	// Path is the absolute local folder path (or "~" / "~/..." / "/..." on Host).
	Path string `json:"path"`
	// Host is empty for a local folder, or an ssh destination for a remote folder.
	Host string `json:"host,omitempty"`
}

// PlaceEntry is one directory entry returned by Places.ReadDir.
type PlaceEntry struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	Dir      bool   `json:"dir"`
	Size     int64  `json:"size"`
	Modified string `json:"modified,omitempty"`
	Symlink  bool   `json:"symlink,omitempty"`
}

// PlaceStat describes a path inside a place.
type PlaceStat struct {
	Path     string `json:"path"`
	Dir      bool   `json:"dir"`
	Size     int64  `json:"size"`
	Modified string `json:"modified,omitempty"`
	Symlink  bool   `json:"symlink,omitempty"`
	Binary   bool   `json:"binary,omitempty"`
}

// PlaceReadOptions bounds Places.ReadFile.
type PlaceReadOptions struct {
	// MaxBytes caps the bytes returned; 0 uses the default (2 MiB), capped at 16 MiB.
	MaxBytes int64
}

// PlaceWriteOptions configures Places.WriteFile.
type PlaceWriteOptions struct {
	// CreateOnly refuses to overwrite an existing file (returns ErrPlaceExists).
	CreateOnly bool
	// AllowBinary allows replacing an existing binary file; when false, replacing a file
	// containing NUL bytes is refused.
	AllowBinary bool
}

// PlaceGrepOptions configures Places.Grep.
type PlaceGrepOptions struct {
	Query           string
	Regex           bool
	CaseInsensitive bool
	Glob            string
	MaxDepth        int
	MaxFiles        int
	Limit           int
}

// PlaceGrepMatch is one matching line returned by Places.Grep.
type PlaceGrepMatch struct {
	Path string `json:"path"`
	Line int    `json:"line"`
	Text string `json:"text"`
}

// PlaceGrepResult is returned by Places.Grep.
type PlaceGrepResult struct {
	Matches   []PlaceGrepMatch `json:"matches"`
	Scanned   int              `json:"scanned"`
	Truncated bool             `json:"truncated,omitempty"`
}

// Errors returned by Places operations.
var (
	ErrPlaceNotFound  = errors.New("places: not found")
	ErrPlaceExists    = errors.New("places: already exists")
	ErrPlaceOutside   = errors.New("places: outside the place")
	ErrPlaceSensitive = errors.New("places: refused: looks like a credential")
	ErrPlaceNotDir    = errors.New("places: not a directory")
	ErrPlaceIsDir     = errors.New("places: is a directory")
	ErrPlaceNotEmpty  = errors.New("places: directory is not empty")
	ErrPlaceRemote    = errors.New("places: remote place error")
	ErrPlaceTooLarge  = errors.New("places: file exceeds size limit")
	ErrPlaceBinary    = errors.New("places: binary file")
)

// Places is the core's shared registry and safe filesystem boundary over local and SSH
// remote folders. Any module may reach it via PlacesOf(h).
type Places interface {
	List(ctx context.Context) ([]Place, error)
	Get(ctx context.Context, id string) (Place, error)
	Add(ctx context.Context, req PlaceAdd) (Place, error)
	Remove(ctx context.Context, id string) error

	// LocalPath resolves a relative path inside a local place to its real on-disk path.
	// Returns ErrPlaceRemote for a remote place.
	LocalPath(ctx context.Context, id, rel string) (string, error)

	Stat(ctx context.Context, id, rel string) (PlaceStat, error)
	ReadDir(ctx context.Context, id, rel string, showHidden bool) ([]PlaceEntry, error)
	ReadFile(ctx context.Context, id, rel string, opts PlaceReadOptions) (data []byte, truncated bool, err error)
	WriteFile(ctx context.Context, id, rel string, data []byte, opts PlaceWriteOptions) (created bool, err error)
	Mkdir(ctx context.Context, id, rel string) error
	Rename(ctx context.Context, id, fromRel, toRel string) error
	Delete(ctx context.Context, id, rel string) error
	Grep(ctx context.Context, id, rel string, opts PlaceGrepOptions) (PlaceGrepResult, error)
}

type placesProvider interface{ Places() Places }

// PlacesOf returns the host's Places service, or false when the host does not offer one.
func PlacesOf(h Host) (Places, bool) {
	p, ok := h.(placesProvider)
	if !ok {
		return nil, false
	}
	pl := p.Places()
	return pl, pl != nil
}
