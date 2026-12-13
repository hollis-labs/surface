package agent

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestChatRouteBoundary(t *testing.T) {
	for _, test := range []struct {
		method, path string
		allowed      bool
	}{
		{"GET", "/conversations/c", true},
		{"GET", "/conversations/c/events", true},
		{"GET", "/conversations/c/search", true},
		{"GET", "/conversations/c/history", true},
		{"POST", "/conversations/c/attachments", true},
		{"DELETE", "/conversations/c/attachments/a", true},
		{"POST", "/conversations/c/turns", true},
		{"POST", "/conversations/c/lease", true},
		{"POST", "/conversations/c/runs/r/cancel", true},
		{"POST", "/conversations/c/lease/takeover", false},
		{"POST", "/conversations/c/approvals/a", false},
		{"POST", "/agents/other/conversation/reset", false},
		{"POST", "/conversations/c/../turns", false},
		{"GET", "/conversations/c%2Fother/events", false},
		{"DELETE", "/conversations/c", false},
		{"GET", "/conversations//events", false},
		{"GET", "/conversations/c/turns", false},
		{"GET", "/conversations/c/tools", false},
		{"GET", "/runs", false},
	} {
		id, ok := chatRoute(test.method, test.path)
		if ok != test.allowed || ok && id != "c" {
			t.Errorf("%s %s = %q %v", test.method, test.path, id, ok)
		}
	}
}

func TestScopedAssistant(t *testing.T) {
	s, k, _, _ := setup(t, Options{})
	scope := k.AppName() + ".chat.assistant"
	for _, val := range []string{scope + ".extra", "other.chat.assistant", k.AppName() + ".chat.agent.missing", k.AppName() + ".chat.*"} {
		if s.ServeScopedChat(httptest.NewRecorder(), httptest.NewRequest("GET", Prefix+"/seats", nil), val) {
			t.Errorf("accepted %s", val)
		}
	}
	for _, path := range []string{"/conversations/missing/events", "/conversations/missing/history", "/setup/secrets", "/grants", "/seats/other", "/profiles", "/chat-access"} {
		if s.ServeScopedChat(httptest.NewRecorder(), httptest.NewRequest("GET", Prefix+path, nil), scope) {
			t.Errorf("accepted %s", path)
		}
	}
	for _, path := range []string{"/setup", "/seats"} {
		rw := httptest.NewRecorder()
		if !s.ServeScopedChat(rw, httptest.NewRequest("GET", Prefix+path, nil), scope) || rw.Code != 200 || strings.Contains(rw.Body.String(), "config_path") || !strings.Contains(rw.Body.String(), "chat_only") {
			t.Errorf("%s = %d %s", path, rw.Code, rw.Body.String())
		}
	}
}
