package api

import (
	"errors"
	"net/http"

	"github.com/hollis-labs/surface/core/internal/kernel"
)

// Open: where one item opens, for a link to it (/o/<kind>/<id> on the page). The id is the
// rest of the path, escaped or not: an id may hold slashes (a note's path).
//
//	GET /api/open/<kind>/<id>   {kind, id, view, args, key?, title?, module?, fallback?}
//
// A kind no module declares (module.Kind) opens in the record window (surface.cite, args
// {kind, id}) and the answer says fallback: true. It opens nothing itself: the page does.
func (s *server) openItem(w http.ResponseWriter, r *http.Request) {
	o, err := s.a.OpenItem(r.Context(), r.PathValue("kind"), r.PathValue("id"))
	switch {
	case errors.Is(err, kernel.ErrBadItem):
		fail(w, http.StatusBadRequest, err)
	case err != nil:
		fail(w, http.StatusInternalServerError, err)
	default:
		ok(w, o)
	}
}
