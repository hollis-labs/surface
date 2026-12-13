package agent

import (
	"net/http"
	"strings"

	"github.com/hollis-labs/surface/module"
)

// A grant names one native agent in this app. External transports have their
// own authority. Use the same selectors for issuance and request handling.
type chatOption struct {
	ID     string   `json:"id"`
	Label  string   `json:"label"`
	Scopes []string `json:"scopes"`
}

func (s *Service) chatOptions(rw http.ResponseWriter, r *http.Request) {
	user, ok := module.UserOf(r.Context())
	if !ok || !user.Person() || user.Role != "owner" {
		fail(rw, 403, "Owner access required.")
		return
	}
	opts := []chatOption{}
	add := func(id, label string) {
		opts = append(opts, chatOption{ID: id, Label: "Chat with " + label, Scopes: []string{s.k.AppName() + ".chat." + id}})
	}
	if s.wire != nil && s.cfg.Tether.URL == "" {
		add("assistant", "app assistant")
		for _, st := range s.wire.sortedSeats() {
			if st.err == "" {
				add("agent."+st.id, st.name+" ("+st.id+")")
			}
		}
	}
	reply(rw, 200, map[string]any{"agents": opts})
}

// ServeScopedChat is the only entry point for a key with a single chat grant.
// It never dispatches to the general app router. A conversation's agent comes
// from the live store, including for event streams and attachment operations.
func (s *Service) ServeScopedChat(rw http.ResponseWriter, r *http.Request, scope string) bool {
	w := s.wire
	if w == nil || s.cfg.Tether.URL != "" || r.URL.RawPath != "" || !strings.HasPrefix(r.URL.Path, Prefix+"/") {
		return false
	}
	grant, ok := strings.CutPrefix(scope, s.k.AppName()+".chat.")
	if !ok {
		return false
	}
	id := w.agent
	var st *seat
	if grant != "assistant" {
		name, found := strings.CutPrefix(grant, "agent.")
		if !found || !seatIDPattern.MatchString(name) {
			return false
		}
		st = w.seats[SeatPrefix+name]
		if st == nil || st.err != "" {
			return false
		}
		id = st.agent()
	}
	rw.Header().Set("Cache-Control", "private, no-store")
	path := strings.TrimPrefix(r.URL.Path, Prefix)
	if r.Method == http.MethodGet {
		switch path {
		case "/setup":
			if st == nil {
				reply(rw, 200, map[string]any{"ready": true, "wire": "conversation", "agent": id, "model": s.cfg.Model, "chat_only": true})
			} else {
				reply(rw, 200, map[string]bool{"ready": false, "chat_only": true})
			}
			return true
		case "/seats":
			// Avoid exposing other agents, local paths, grants, usage or host settings.
			agents := []any{}
			if st != nil {
				sessions := []seatSession{}
				if session, err := s.seatSession(r.Context(), w, st); err == nil && session != nil {
					sessions = append(sessions, *session)
				}
				agents = append(agents, map[string]any{"seat": st.id, "name": st.name, "display_name": st.displayName(), "summary": st.summary,
					"shape": "continuity", "max_sessions": 1, "adapter": "nanite", "model": st.model, "sessions": sessions, "chat_only": true})
			}
			reply(rw, 200, map[string]any{"seats": agents, "chat_only": true})
			return true
		}
	}
	if path != "/agents/"+id+"/conversation" || r.Method != http.MethodPost {
		conv, allowed := chatRoute(r.Method, path)
		if !allowed || w.agentOf(r.Context(), conv) != id {
			return false
		}
	}
	http.StripPrefix(Prefix, stopConversationStreams(refusalStatus(w.handler))).ServeHTTP(rw, r)
	return true
}

func chatRoute(method, path string) (string, bool) {
	rest, ok := strings.CutPrefix(path, "/conversations/")
	if !ok || strings.ContainsAny(rest, `\%`) {
		return "", false
	}
	parts := strings.Split(rest, "/")
	for _, p := range parts {
		if p == "" || p == "." || p == ".." {
			return "", false
		}
	}
	switch method {
	case http.MethodGet:
		if len(parts) == 1 || len(parts) == 2 && (parts[1] == "events" || parts[1] == "history" || parts[1] == "search") {
			return parts[0], true
		}
	case http.MethodPost:
		if len(parts) == 2 && (parts[1] == "attachments" || parts[1] == "lease" || parts[1] == "turns") || len(parts) == 4 && parts[1] == "runs" && parts[3] == "cancel" {
			return parts[0], true
		}
	case http.MethodDelete:
		if len(parts) == 3 && parts[1] == "attachments" {
			return parts[0], true
		}
	}
	return "", false
}
