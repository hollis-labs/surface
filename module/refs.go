package module

import (
	"context"
	"errors"
	"regexp"
	"strconv"
	"strings"
)

// RefKind is a kind of reference a module resolves: a Torque task id, a fragment, a path in
// one of the owner's places. The page finds references in any text (detection is the page's,
// web/src/cite); when it shows one as a chip, the core asks the module that declared the kind
// what it is (GET /api/cite/resolve) and, when the owner opens it, for the whole record
// (GET /api/cite/record).
//
// Resolving is reading. A Resolve or Record must never write anything, here or anywhere it
// reaches: the page asks for every reference it shows, without the owner doing anything.
type RefKind struct {
	// Kind names the kind in the app: dotted lower case, "<system>.<thing>" ("torque.task",
	// "fragments.fragment"), or one word ("path"). It is the kind id the page's detector uses.
	Kind string `json:"kind"`
	// Label is the kind as a person reads it ("Torque task").
	Label string `json:"label"`
	// Parse recognizes a written entity-card reference (including aliases) and returns
	// its canonical ID. hint is the caller's entity_kind. It must be pure and quick:
	// no I/O. The core still applies Normalize, ID and Ready before resolution.
	// Explicit "<kind>:<id>" references need no parser. Ambiguous matches are not guessed.
	Parse func(ref, hint string) (id string, ok bool) `json:"-"`
	// ID, when set, is what an id of this kind looks like. An id that does not match (after
	// Normalize) is not passed to Resolve or Record: it is answered as unsupported
	// (RefUnsupported), since nothing was looked up.
	ID *regexp.Regexp `json:"-"`
	// Normalize, when set, maps a written form of an id to the kind's canonical id before the
	// ID check ("example/app#41" or a pull request URL to "github:example/app#41"), so Resolve
	// and Record only ever see canonical ids. The answer is still keyed by the id as the
	// caller wrote it. It returns the id unchanged (or "") for a form it does not know. It
	// must be quick and must not reach a service: it is run for every id, cached or not.
	Normalize func(ctx context.Context, h Host, id string) string `json:"-"`
	// Form is the canonical form as a person writes it ("github:owner/repo#N"). When set, an
	// id still not understood is answered with "Write it as <Form>."
	Form string `json:"-"`
	// Ready reports whether the kind can be resolved now (its service is configured). Nil is
	// always. Read the module's settings here, at the moment of use. It must be quick.
	Ready func(ctx context.Context, h Host) bool `json:"-"`
	// Resolve looks up a batch of ids (at most 50) and returns what it found, by id. An id
	// missing from the map was not found. An error fails the whole batch (the service is
	// down), which the page shows as an error it may retry, not as "not found".
	Resolve func(ctx context.Context, h Host, ids []string) (map[string]RefEntity, error) `json:"-"`
	// Record reads one reference whole, with its Body, for the record window. Nil means the
	// kind has no more to show than its preview. ErrRefNotFound when there is no such record.
	Record func(ctx context.Context, h Host, id string) (RefEntity, error) `json:"-"`
}

// ErrRefNotFound is a Record's answer for a reference with nothing behind it (or nothing the
// owner may read: the services do not tell the two apart).
var ErrRefNotFound = errors.New("surface: no such record")

// RefEntity is what a reference stands for, in the one shape every kind is drawn with: the
// chip's label, the preview card, and the record window.
type RefEntity struct {
	Title    string `json:"title"`
	Subtitle string `json:"subtitle,omitempty"`
	// Description is a short preview: a few lines, plain text.
	Description string     `json:"description,omitempty"`
	Status      *RefStatus `json:"status,omitempty"`
	Fields      []RefField `json:"fields,omitempty"`
	// UpdatedAt is when the thing last changed (RFC 3339), for "updated 3m ago".
	UpdatedAt string `json:"updatedAt,omitempty"`
	// ChipLabel is what the inline chip says once resolved ("Task: Fix the thing"). Empty:
	// what was written.
	ChipLabel string `json:"chipLabel,omitempty"`
	// URL is where the thing lives outside the app, offered as a link on the card.
	URL string `json:"url,omitempty"`
	// Download is where the page gets the thing's original bytes, for a file; empty when there
	// are none to get (the page then offers no Download, only an export of what it shows).
	Download string `json:"download,omitempty"`
	// Open is what opening the reference does in the app: a command and its arguments ("work.open"
	// with the workspace and item). Nil: the core's record window shows it.
	Open *RefOpen `json:"open,omitempty"`
	// Body is the whole record, for the record window. Only a Record fills it. It is Markdown,
	// or a JSON document (text that parses as a JSON object or array, such as a Caster doc a
	// tool wrote): the page draws that as labeled fields and lists, with the raw JSON a toggle
	// away. A Description is never a fragment of JSON text: summarize the document instead.
	Body string `json:"body,omitempty"`
	// Unavailable, when set, says the reference names something this app knows about but
	// cannot show, and why. It is not "not found" (leave the id out of Resolve's map for that)
	// and not a failed lookup of the whole batch (return an error for that). Title and Fields
	// still describe what is known (the name, the path), so the card can say which thing.
	Unavailable *RefUnavailable `json:"unavailable,omitempty"`
	// Preview is a bounded look at the thing itself, for the card's one visual: a few lines of
	// text (the cited ones marked) or an image. A preview may carry it; it must stay small.
	Preview *RefPreview `json:"preview,omitempty"`
}

// RefPreview is a bounded look at a file: text lines or an image.
type RefPreview struct {
	// Kind is "text" or "image".
	Kind string `json:"kind"`
	// Lines are the text shown, Lines[0] being line Start of the file (counted from 1).
	Lines []string `json:"lines,omitempty"`
	Start int      `json:"start,omitempty"`
	// Total is how many lines the file has; 0 when that is not known.
	Total int `json:"total,omitempty"`
	// Truncated says there is more text than Lines, before or after them.
	Truncated bool `json:"truncated,omitempty"`
	// MarkStart and MarkEnd are the cited lines (inclusive); 0 when none were cited.
	MarkStart int `json:"markStart,omitempty"`
	MarkEnd   int `json:"markEnd,omitempty"`
	// Image is where the page loads an image's thumbnail; Full is the image at full size.
	Image  string `json:"image,omitempty"`
	Full   string `json:"full,omitempty"`
	Width  int    `json:"width,omitempty"`
	Height int    `json:"height,omitempty"`
	// ReadAt is when this was read (RFC 3339), so the card can say how fresh it is.
	ReadAt string `json:"readAt,omitempty"`
}

// LineRange is a cited range of lines as a file reference carries it ("#L12" or "#L12-20" at
// the end of the id). It returns the id without it, and 0, 0 when there is none.
func LineRange(id string) (rest string, start, end int) {
	i := strings.LastIndex(id, "#L")
	if i < 0 {
		return id, 0, 0
	}
	a, b, ranged := strings.Cut(id[i+2:], "-")
	start, err := strconv.Atoi(a)
	if err != nil || start < 1 || start > 999999 {
		return id, 0, 0
	}
	end = start
	if ranged {
		if end, err = strconv.Atoi(b); err != nil || end < start || end > 999999 {
			return id, 0, 0
		}
	}
	return id[:i], start, end
}

// RefUnavailable is why a reference cannot be shown.
type RefUnavailable struct {
	// Reason is one of the RefUnavailable* words.
	Reason string `json:"reason"`
	// Message says it to the owner, with what would make it work if anything would.
	Message string `json:"message,omitempty"`
}

// Why a reference cannot be shown. Missing is not one of these: that is "not found".
const (
	// RefUnsupported: a form of the kind this app does not preview (a forge it has no reader
	// for, an id shape it does not resolve).
	RefUnsupported = "unsupported"
	// RefOutside: outside every place or root this app is allowed to read.
	RefOutside = "outside"
	// RefRefused: deliberately not read (it looks like a credential).
	RefRefused = "refused"
	// RefUnreadable: it is there but could not be read (permissions).
	RefUnreadable = "unreadable"
	// RefUnreachable: the machine or service that holds it did not answer. Worth retrying.
	RefUnreachable = "unreachable"
)

// Unavailable is a RefEntity for something known by name that cannot be shown.
func Unavailable(title, reason, message string, fields ...RefField) RefEntity {
	return RefEntity{Title: title, ChipLabel: title, Fields: fields,
		Unavailable: &RefUnavailable{Reason: reason, Message: message}}
}

// RefStatus is a record's state as a label and a tone.
type RefStatus struct {
	Label string `json:"label"`
	// Tone is one of neutral, info, success, warning, danger.
	Tone string `json:"tone"`
}

// RefField is one line of the card: a label and a value.
type RefField struct {
	Label string `json:"label"`
	Value string `json:"value"`
	// Mono sets the value in the monospace face (an id, a path).
	Mono bool `json:"mono,omitempty"`
}

// RefOpen is a command the page runs to open a reference in the app's own window.
type RefOpen struct {
	Command string         `json:"command"`
	Args    map[string]any `json:"args,omitempty"`
}

var refKindRe = regexp.MustCompile(`^[a-z][a-z0-9]*(\.[a-z0-9]+)*$`)

// ValidRefKind reports whether s can name a reference kind.
func ValidRefKind(s string) bool { return len(s) <= 64 && refKindRe.MatchString(s) }

// StatusTone is the usual tone of a status word: done is success, blocked is danger, and so on.
// For a module projecting its own records onto RefStatus.
func StatusTone(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "done", "completed", "complete", "merged", "active", "approved", "saved", "published", "resolved":
		return "success"
	case "doing", "in_progress", "in-progress", "running", "queued", "started", "open":
		return "info"
	case "review", "in_review", "paused", "waiting", "draft", "superseded":
		return "warning"
	case "blocked", "failed", "canceled", "deprecated", "deleted",
		"cancel" + "led": // the British spelling, as some services write it

		return "danger"
	}
	return "neutral"
}

// RefPrefixes recognizes colon-prefixed references and bare IDs with an alias hint.
// Prefixes omit the colon. A module with more involved syntax can supply its own Parse.
func RefPrefixes(prefixes ...string) func(string, string) (string, bool) {
	return func(ref, hint string) (string, bool) {
		for _, prefix := range prefixes {
			if id, ok := strings.CutPrefix(ref, prefix+":"); ok && id != "" {
				return id, true
			}
		}
		for _, prefix := range prefixes {
			if hint == prefix {
				return ref, true
			}
		}
		return "", false
	}
}
