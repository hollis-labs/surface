package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hollis-labs/surface/core/internal/contextprofile"
	"github.com/hollis-labs/surface/module"
)

func TestContextAuthoringHTTPRevisionAndHistory(t *testing.T) {
	s, k, _, _ := setup(t, Options{})
	mux := http.NewServeMux()
	s.Mount(mux)
	events := 0
	unsub := k.Events().Subscribe("agent.contexts", func(module.Event) { events++ })
	defer unsub()
	request := func(method, path, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(method, Prefix+path, strings.NewReader(body)))
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		return w
	}
	request("PUT", "/contexts/focus", `{"context":{},"reason":"create"}`, 400)
	w := request("PUT", "/contexts/focus", `{"context":{"tools":["notes_write"],"tools_only":["notes_read"]},"revision":"","reason":"create"}`, 200)
	var first contextprofile.Record
	if err := json.Unmarshal(w.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	request("PUT", "/contexts/focus", `{"context":{},"revision":"","reason":"overwrite"}`, 409)
	request("PUT", "/contexts/focus", `{"context":{"name":"different"},"revision":"","reason":"create"}`, 400)
	w = request("GET", "/contexts/focus", "", 200)
	if !strings.Contains(w.Body.String(), `"tools_only":["notes_read"]`) {
		t.Fatal(w.Body.String())
	}
	request("DELETE", "/contexts/focus", `{"revision":"old","reason":"remove"}`, 409)
	body, _ := json.Marshal(contextDelete{Revision: first.Revision, Reason: "remove"})
	request("DELETE", "/contexts/focus", string(body), 204)
	request("GET", "/contexts/focus", "", 404)
	w = request("GET", "/contexts/focus/history", "", 200)
	if !strings.Contains(w.Body.String(), first.Revision) || !strings.Contains(w.Body.String(), `"reason":"remove"`) {
		t.Fatal(w.Body.String())
	}
	if events != 2 {
		t.Fatalf("successful writes should publish events, got %d", events)
	}
}

func TestContextToolsRequireFreshApprovalAndCannotPin(t *testing.T) {
	s, _, _, _ := setup(t, Options{})
	for _, tool := range s.contextTools() {
		switch tool.Name {
		case "context_profile_put", "context_profile_delete":
			if tool.Level != module.LevelConfirm {
				t.Fatalf("%s bypasses fresh approval", tool.Name)
			}
		case "context_profile_list", "context_profile_get":
			if tool.Level != module.LevelRead {
				t.Fatalf("%s should be read-only", tool.Name)
			}
		default:
			t.Fatalf("unexpected context authority: %s", tool.Name)
		}
	}
	for _, tool := range s.contextTools() {
		if tool.Name != "context_profile_put" {
			continue
		}
		if _, err := tool.Call(t.Context(), json.RawMessage(`{"context":{"name":"focus"},"reason":"create"}`)); err == nil {
			t.Fatal("tool omitted revision")
		}
		if _, err := tool.Call(t.Context(), json.RawMessage(`{"context":{"name":"focus"},"revision":"","reason":"create"}`)); err != nil {
			t.Fatal(err)
		}
	}
}
