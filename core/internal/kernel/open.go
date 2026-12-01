package kernel

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/hollis-labs/surface/module"
)

// Single items: where one item of a kind opens (Manifest.Kinds). A link to an item
// (/o/<kind>/<id> on the page) asks here which view to open with what; a kind no module
// declares opens in the record window, as a reference does.

const (
	// RecordView is the core's record window, where an item of a kind no module declares opens.
	RecordView  = "surface.cite"
	openTitleT  = 3 * time.Second
	maxItemID   = 2048
	openCommand = "surface.open"
)

// ErrBadItem means a link names no item this app could open: a kind that is not a kind, or
// an empty or overlong id.
var ErrBadItem = errors.New("not a link to an item")

// boundKind is a module's item kind bound to its Host.
type boundKind struct {
	module.Kind
	Module string
	h      module.Host
}

// ItemOpen is where one item opens: the answer to GET /api/open/<kind>/<id>.
type ItemOpen struct {
	Kind  string         `json:"kind"`
	ID    string         `json:"id"`
	View  string         `json:"view"`
	Args  map[string]any `json:"args"`
	Key   string         `json:"key,omitempty"`
	Title string         `json:"title,omitempty"`
	// Module is the module that declares the kind; empty for the fallback.
	Module string `json:"module,omitempty"`
	// Fallback: no module declares the kind, so the item opens in the record window.
	Fallback bool `json:"fallback,omitempty"`
}

// addKinds binds a module's item kinds. Each names one of the module's own views (views is
// the set of them), and each kind is declared once in the app.
func (a *App) addKinds(h *host, views map[string]bool) error {
	for _, k := range h.man.Kinds {
		if !module.ValidRefKind(k.Kind) {
			return fmt.Errorf("surface: module %q declares item kind %q: not a valid kind", h.id, k.Kind)
		}
		if !views[k.View] {
			return fmt.Errorf("surface: item kind %q of module %q opens in %q, which is not one of its views", k.Kind, h.id, k.View)
		}
		if by, dup := a.kinds[k.Kind]; dup {
			return fmt.Errorf("surface: item kind %q is declared by both %s and %s", k.Kind, by.Module, h.id)
		}
		a.kinds[k.Kind] = &boundKind{Kind: k, Module: h.id, h: h}
	}
	return nil
}

// ItemKinds lists the declared item kinds, for a test or a listing.
func (a *App) ItemKinds() map[string]string {
	out := make(map[string]string, len(a.kinds))
	for k, b := range a.kinds {
		out[k] = b.View
	}
	return out
}

// OpenItem says where one item opens: the view its kind's module declared, with that view's
// arguments for it, or, for a kind no module declares, the record window. It opens nothing.
func (a *App) OpenItem(ctx context.Context, kind, id string) (ItemOpen, error) {
	if !module.ValidRefKind(kind) {
		return ItemOpen{}, fmt.Errorf("%w: %q is not a kind", ErrBadItem, kind)
	}
	if strings.TrimSpace(id) == "" || len(id) > maxItemID {
		return ItemOpen{}, fmt.Errorf("%w: give an id of 1 to %d characters", ErrBadItem, maxItemID)
	}
	// A reference kind's written forms (a GitHub URL, owner/repo#n, a shortcut) open as its
	// canonical id, as ResolveRefs and RecordRef answer them.
	if r, err := a.ref(ctx, kind); err == nil {
		id = r.canonical(ctx, strings.TrimSpace(id))
	}
	if k, ok := a.kinds[kind]; ok {
		out := ItemOpen{Kind: kind, ID: id, View: k.View, Args: k.KindArgs(id), Module: k.Module}
		if k.Key != nil {
			out.Key = k.Key(id)
		}
		if k.Title != nil {
			tctx, cancel := context.WithTimeout(ctx, openTitleT)
			title, err := k.Title(tctx, k.h, id)
			cancel()
			if err != nil {
				a.log.Debug("an item's title could not be read", "kind", kind, "err", err)
			} else {
				out.Title = title
			}
		}
		return out, nil
	}
	out := ItemOpen{Kind: kind, ID: id, View: RecordView, Args: map[string]any{"kind": kind, "id": id},
		Key: kind + ":" + id, Fallback: true}
	// A reference kind may name it; a failed or missing lookup only leaves the title out.
	if _, err := a.ref(ctx, kind); err == nil {
		if found, err := a.ResolveRefs(ctx, kind, []string{id}); err == nil {
			if e := found[id]; e != nil && e.Unavailable == nil {
				out.Title = e.Title
			}
		}
	}
	return out, nil
}

// itemOpen is the RefEntity.Open for an item of a declared kind: the core's surface.open.
// Nil when no module declares the kind.
func (a *App) itemOpen(kind, id string) *module.RefOpen {
	if _, ok := a.kinds[kind]; !ok {
		return nil
	}
	return &module.RefOpen{Command: openCommand, Args: map[string]any{"kind": kind, "id": id}}
}

// openItemCommand opens one item where its kind opens (OpenItem): what a link does, as a
// command the agent and a RefEntity can name.
func openItemCommand(a *App) module.Command {
	return module.Command{
		ID: openCommand, Title: "Open an item by its kind and id", Section: "Windows", Hidden: true,
		Run: func(ctx context.Context, h module.Host, args map[string]any) (any, error) {
			kind, _ := args["kind"].(string)
			id, _ := args["id"].(string)
			o, err := a.OpenItem(ctx, kind, id)
			if err != nil {
				return nil, err
			}
			return h.Desk().Open(ctx, o.View, module.OpenOptions{Args: o.Args, Key: o.Key, Title: o.Title})
		},
	}
}
