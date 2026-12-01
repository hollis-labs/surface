package agent

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/hollis-labs/libs/agent/steer"
	"github.com/hollis-labs/surface/core/internal/contextprofile"
	"github.com/hollis-labs/surface/core/internal/kernel"
	"github.com/hollis-labs/surface/module"
)

// Context authoring is separate from activation: a saved definition takes effect only
// where the owner pins it (turntools.go).
type contextWrite struct {
	Context  steer.Preset `json:"context"`
	Revision *string      `json:"revision"`
	Reason   string       `json:"reason"`
}

type contextDelete struct {
	Name     string `json:"name"`
	Revision string `json:"revision"`
	Reason   string `json:"reason"`
	// Force deletes a pinned context and its pins (owner only).
	Force bool `json:"force,omitempty"`
}

func (s *Service) putContext(ctx context.Context, in contextWrite) (contextprofile.Record, error) {
	if in.Revision == nil {
		return contextprofile.Record{}, contextprofile.ErrInvalid
	}
	r, err := s.contexts.Put(ctx, in.Context, *in.Revision, in.Reason)
	if err == nil {
		s.k.Events().Publish("agent.contexts", map[string]string{"name": r.Name, "revision": r.Revision})
	}
	return r, err
}

func (s *Service) deleteContext(ctx context.Context, in contextDelete) error {
	err := s.contexts.Delete(ctx, in.Name, in.Revision, in.Reason, in.Force)
	if err == nil {
		s.k.Events().Publish("agent.contexts", map[string]string{"name": in.Name, "deleted": "true"})
	}
	return err
}

func contextError(w http.ResponseWriter, err error) {
	if errors.Is(err, contextprofile.ErrPinned) {
		reply(w, http.StatusConflict, map[string]string{"code": "context_pinned", "message": err.Error()})
		return
	}
	status := http.StatusInternalServerError
	switch {
	case errors.Is(err, contextprofile.ErrNotFound):
		status = http.StatusNotFound
	case errors.Is(err, contextprofile.ErrConflict):
		status = http.StatusConflict
	case errors.Is(err, contextprofile.ErrInvalid):
		status = http.StatusBadRequest
	}
	fail(w, status, err.Error())
}

func (s *Service) contextRoutes(mux *http.ServeMux) {
	s.pinRoutes(mux)
	mux.HandleFunc("GET "+Prefix+"/contexts", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.contexts.List(r.Context())
		if err != nil {
			contextError(w, err)
			return
		}
		reply(w, http.StatusOK, v)
	})
	mux.HandleFunc("GET "+Prefix+"/contexts/{name}", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.contexts.Get(r.Context(), r.PathValue("name"))
		if err != nil {
			contextError(w, err)
			return
		}
		reply(w, http.StatusOK, v)
	})
	mux.HandleFunc("GET "+Prefix+"/contexts/{name}/history", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.contexts.History(r.Context(), r.PathValue("name"))
		if err != nil {
			contextError(w, err)
			return
		}
		reply(w, http.StatusOK, v)
	})
	mux.HandleFunc("PUT "+Prefix+"/contexts/{name}", func(w http.ResponseWriter, r *http.Request) {
		var in contextWrite
		if !decode(w, r, &in) {
			return
		}
		name := r.PathValue("name")
		if in.Context.Name != "" && in.Context.Name != name {
			fail(w, 400, "path and context name differ")
			return
		}
		in.Context.Name = name
		v, err := s.putContext(r.Context(), in)
		if err != nil {
			contextError(w, err)
			return
		}
		reply(w, http.StatusOK, v)
	})
	mux.HandleFunc("DELETE "+Prefix+"/contexts/{name}", func(w http.ResponseWriter, r *http.Request) {
		var in contextDelete
		if !decode(w, r, &in) {
			return
		}
		in.Name = r.PathValue("name")
		if in.Force && module.ActorOf(r.Context()) != module.ActorOwner {
			fail(w, http.StatusForbidden, "Only the owner can delete a pinned context.")
			return
		}
		if err := s.deleteContext(r.Context(), in); err != nil {
			contextError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}

func (s *Service) contextTools() []kernel.BoundTool {
	t := func(name, desc string, level module.Level, input string, run func(context.Context, json.RawMessage) (any, error)) kernel.BoundTool {
		return kernel.BoundTool{Tool: module.Tool{Name: name, Description: desc, Level: level, Input: schema(input)}, Module: "agent", Call: run}
	}
	return []kernel.BoundTool{
		t("context_profile_list", "List the owner's saved context definitions and their revision tokens. Saved contexts are not activated by these tools.", module.LevelRead,
			`{"type":"object","properties":{}}`, func(ctx context.Context, _ json.RawMessage) (any, error) { return s.contexts.List(ctx) }),
		t("context_profile_get", "Read a saved context and its revision token before proposing a change. Set history to read backed-up definitions.", module.LevelRead,
			`{"type":"object","properties":{"name":{"type":"string"},"history":{"type":"boolean"}},"required":["name"]}`, func(ctx context.Context, raw json.RawMessage) (any, error) {
				var in struct {
					Name    string
					History bool
				}
				if err := json.Unmarshal(raw, &in); err != nil {
					return nil, err
				}
				if in.History {
					return s.contexts.History(ctx, in.Name)
				}
				return s.contexts.Get(ctx, in.Name)
			}),
		t("context_profile_put", "Propose a whole named context definition. Every write asks the owner. Supply the current revision, or an explicit empty revision to create; a stale revision fails. Replacements keep a backup. Does not pin or activate the context. tools is advisory; tools_only records the requested hard allowlist separately.", module.LevelConfirm,
			`{"type":"object","properties":{"context":{"type":"object","description":"steer Preset: name, about, slots, instructions, tools, tools_only, knowledge {refs, token_budget}, skills, reflexes, rules, output_style, delivery, dispatch, clues [{kind,value}], icon, color.","properties":{"name":{"type":"string"}},"required":["name"]},"revision":{"type":"string"},"reason":{"type":"string"}},"required":["context","revision","reason"]}`, func(ctx context.Context, raw json.RawMessage) (any, error) {
				var in contextWrite
				if err := json.Unmarshal(raw, &in); err != nil {
					return nil, err
				}
				return s.putContext(ctx, in)
			}),
		t("context_profile_delete", "Delete a saved context after asking the owner. Requires its current revision and keeps a backup.", module.LevelConfirm,
			`{"type":"object","properties":{"name":{"type":"string"},"revision":{"type":"string"},"reason":{"type":"string"}},"required":["name","revision","reason"]}`, func(ctx context.Context, raw json.RawMessage) (any, error) {
				var in contextDelete
				if err := json.Unmarshal(raw, &in); err != nil {
					return nil, err
				}
				in.Force = false // pins are the owner's: a pinned context stays
				if err := s.deleteContext(ctx, in); err != nil {
					return nil, err
				}
				return map[string]string{"deleted": in.Name}, nil
			}),
	}
}
