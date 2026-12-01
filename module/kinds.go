package module

import "context"

// Kind says where one item of a kind opens: which of the module's views, with what arguments.
// It is what a link to a single item goes through (/o/<kind>/<id> on the page, answered by
// GET /api/open/<kind>/<id>), and the core's surface.open command.
//
// A kind is named as a reference kind is ("notes.note", "drafts.draft"), and when the same
// kind is also a RefKind (of this module or another), a RefEntity of it that names no Open
// opens through this Kind. A kind no module declares opens in the core's record window
// (surface.cite), as a reference with no window of its own does.
type Kind struct {
	// Kind names the kind: dotted lower case, as RefKind.Kind. One module declares it.
	Kind string `json:"kind"`
	// View is the id of one of the module's own views: the one an item of this kind opens in.
	View string `json:"view"`
	// Args are what the view is opened with for the item. Nil opens it with {"id": id}.
	Args func(id string) map[string]any `json:"-"`
	// Key, when set, is the window key for the item, so each item has its own window of a
	// Multi view and opening it again brings that window forward. Nil opens the view without
	// a key: its main window, showing the item.
	Key func(id string) string `json:"-"`
	// Title, when set, names the item for the window's title and the link's answer. It is
	// reading: it must not write anything, and it must be quick (the core bounds it). An error
	// leaves the title out; the view itself says when the item is not there.
	Title func(ctx context.Context, h Host, id string) (string, error) `json:"-"`
}

// KindArgs returns the arguments a Kind opens its view with for id: Args(id), or {"id": id}.
func (k Kind) KindArgs(id string) map[string]any {
	if k.Args != nil {
		if a := k.Args(id); a != nil {
			return a
		}
	}
	return map[string]any{"id": id}
}
