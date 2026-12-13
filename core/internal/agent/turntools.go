package agent

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	chat "github.com/hollis-labs/libs/agent/chat"
	"github.com/hollis-labs/libs/agent/steer"
	nanite "github.com/hollis-labs/nanite/agent"

	"github.com/hollis-labs/surface/core/internal/contextprofile"
	"github.com/hollis-labs/surface/module"
)

// Context activation, the minimal slice: the owner pins a saved context to a
// conversation (the embedded agent's or a local Nanite seat's), and its tool allowlist
// is enforced by Nanite from the next turn. Only conversation scope and the
// until-unpinned lifetime exist; there is no UI yet.
//
//	POST   /api/agent/contexts/pin                         {context, scope: {kind: "conversation", id}}
//	DELETE /api/agent/contexts/pin/{id}
//	GET    /api/agent/contexts/active?scope=conversation:<id>   {scope, pins, tool_policy}

// codeContextNotApplied refuses a turn whose tool restriction could not be confirmed.
const codeContextNotApplied = "context_not_applied"

// toolFloor is always allowed under a restriction, beside Nanite's own ask_user and
// return_result: Nanite's denial tells the model to ask the owner with card_ask.
var toolFloor = []string{"card_ask"}

// errNotEnforced: the runtime does not report per-turn tool policy support.
var errNotEnforced = errors.New("the runtime does not enforce per-turn tool policy")

// turnTools is chatrunner.Options.TurnTools: the pinned context's tool policy for each
// root turn. enforced reports the runtime's Capabilities().ToolPolicy.
func (s *Service) turnTools(enforced func() bool) func(context.Context, chat.Turn) (*nanite.ToolPolicy, error) {
	return func(ctx context.Context, turn chat.Turn) (*nanite.ToolPolicy, error) {
		conversation := originalChatID(turn.ConversationID)
		pin, policy, err := s.toolPolicy(ctx, conversation)
		if err == nil && quickTurn(turn.Meta) {
			policy = nanite.ToolPolicy{ID: quickPolicy, Restricted: true}
		}
		if err == nil && policy.Restricted && !enforced() {
			err = errNotEnforced
		}
		if err != nil {
			name := "pinned to this conversation"
			if pin != nil {
				name = pin.Context
			}
			s.log.Warn("turn refused: the context's tool restriction was not applied", "conversation", conversation, "context", name, "err", err)
			return nil, &chat.RejectedError{Code: codeContextNotApplied,
				Message: fmt.Sprintf("The tool restriction for context %s could not be applied. Nothing was sent to the agent.", name)}
		}
		return &policy, nil
	}
}

// toolPolicy resolves the conversation's pinned context through steer into a Nanite
// tool policy. No pin, or a context without tools_only, is an explicit "no
// restriction". Any doubt about a pin (a read error, a deleted context, an invalid
// policy) is an error, never an open policy.
func (s *Service) toolPolicy(ctx context.Context, conversation string) (*contextprofile.Pin, nanite.ToolPolicy, error) {
	open := nanite.ToolPolicy{Restricted: false}
	pin, err := s.contexts.PinFor(ctx, contextprofile.Scope{Kind: contextprofile.ScopeConversation, ID: conversation})
	if err != nil || pin == nil {
		return nil, open, err
	}
	rec, err := s.contexts.Get(ctx, pin.Context)
	if err != nil {
		return pin, open, err
	}
	reg, err := steer.NewRegistry()
	if err == nil {
		err = reg.Add(steer.LayerOwner, "", rec.Preset)
	}
	if err != nil {
		return pin, open, err
	}
	resolved, err := reg.Resolve(rec.Name)
	if err != nil {
		return pin, open, err
	}
	if !resolved.ToolsRestricted {
		return pin, open, nil
	}
	policy := nanite.ToolPolicy{ID: rec.Name + "@" + rec.Revision, Revision: rec.Revision, Restricted: true,
		Allow: resolved.Preset.ToolsOnly, Floor: toolFloor}
	if err = policy.Validate(); err != nil {
		return pin, open, err
	}
	return pin, policy, nil
}

func (s *Service) pinRoutes(mux *http.ServeMux) {
	owner := func(w http.ResponseWriter, r *http.Request) bool {
		if module.ActorOf(r.Context()) != module.ActorOwner {
			fail(w, http.StatusForbidden, "Only the owner can pin contexts.")
			return false
		}
		return true
	}
	mux.HandleFunc("POST "+Prefix+"/contexts/pin", func(w http.ResponseWriter, r *http.Request) {
		if !owner(w, r) {
			return
		}
		var in struct {
			Context string               `json:"context"`
			Scope   contextprofile.Scope `json:"scope"`
		}
		if !decode(w, r, &in) {
			return
		}
		if in.Scope.Kind != contextprofile.ScopeConversation || in.Scope.ID == "" {
			fail(w, http.StatusBadRequest, "scope must be {kind: \"conversation\", id}")
			return
		}
		if !s.localConversation(r.Context(), in.Scope.ID) {
			fail(w, http.StatusNotFound, "no such conversation of the embedded agent or a local seat")
			return
		}
		p, err := s.contexts.Pin(r.Context(), in.Context, in.Scope)
		if err != nil {
			contextError(w, err)
			return
		}
		reply(w, http.StatusOK, p)
	})
	mux.HandleFunc("DELETE "+Prefix+"/contexts/pin/{id}", func(w http.ResponseWriter, r *http.Request) {
		if !owner(w, r) {
			return
		}
		if err := s.contexts.Unpin(r.Context(), r.PathValue("id")); err != nil {
			contextError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET "+Prefix+"/contexts/active", func(w http.ResponseWriter, r *http.Request) {
		if !owner(w, r) {
			return
		}
		kind, id, _ := strings.Cut(r.URL.Query().Get("scope"), ":")
		if kind != contextprofile.ScopeConversation || id == "" {
			fail(w, http.StatusBadRequest, "scope=conversation:<id>")
			return
		}
		pin, policy, err := s.toolPolicy(r.Context(), id)
		out := map[string]any{"scope": contextprofile.Scope{Kind: kind, ID: id}, "pins": []contextprofile.Pin{}, "tool_policy": policy}
		if pin != nil {
			out["pins"] = []contextprofile.Pin{*pin}
		}
		if err != nil {
			// What the next turn would meet: it is refused.
			out["tool_policy"], out["error"] = nil, map[string]string{"code": codeContextNotApplied, "message": err.Error()}
		}
		reply(w, http.StatusOK, out)
	})
}

// localConversation reports a conversation on this app's wire: the embedded agent's
// or a local seat's.
func (s *Service) localConversation(ctx context.Context, id string) bool {
	if s.wire == nil || s.wire.store == nil {
		return false
	}
	_, err := s.wire.store.Get(ctx, id)
	return err == nil
}
