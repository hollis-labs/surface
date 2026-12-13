package agent

import (
	"strings"
	"testing"

	"github.com/hollis-labs/libs/llm/core/llmtypes"
)

func TestQuickLocalOnly(t *testing.T) {
	const local = `{"providers":{"fast":{"wire":"openai-chat","base_url":"http://127.0.0.1:8182/v1","auth":"none"}},"use":{"chat":{"provider":"fast","model":"small"}}}`
	if _, m, err := localChat([]byte(local)); err != nil || m != "small" {
		t.Fatalf("local model %q: %v", m, err)
	}
	for _, pair := range [][2]string{
		{"127.0.0.1", "example.org"}, {"127.0.0.1", "127.0.0.1@localhost"}, {":8182", ""}, {"none", "bearer"},
		{`"auth":"none"`, `"auth":"none","key_env":"OTHER"`},
		{`"fast":`, `"other":{"wire":"openai-chat","base_url":"http://127.0.0.1:8181/v1","auth":"none"},"fast":`},
	} {
		if _, _, err := localChat([]byte(strings.Replace(local, pair[0], pair[1], 1))); err == nil {
			t.Errorf("accepted %v", pair)
		}
	}
}

func TestQuickTextOnly(t *testing.T) {
	req := llmtypes.ChatRequest{SystemPrompt: "application instructions", Messages: []llmtypes.ChatMessage{
		{Role: "user", Content: strings.Repeat("x", quickLimit)}, {Role: "assistant", Content: "orphan"},
		{Role: "user", Content: "hi"}, {Role: "assistant", Content: "raw", ContentBlocks: []llmtypes.ContentBlock{{Type: "thinking", Text: "private"}, {Type: "text", Text: "hello"}, {Type: "tool_result", Text: "hidden"}}},
		{Role: "tool", Content: "hidden"}, {Role: "user", Content: "again"},
	}}
	q, err := quickRequest(req, "light")
	if err != nil || !strings.Contains(q.SystemPrompt, req.SystemPrompt) || q.Model != "light" || q.MaxTokens != 768 || len(q.Messages) != 3 || q.Messages[0].Content != "hi" || q.Messages[1].Content != "hello" || len(q.Messages[1].ContentBlocks) > 0 || q.Messages[2].Content != "again" {
		t.Fatalf("quick output: %+v %v", q, err)
	}
	req.Messages[5].Content = strings.Repeat("ü", quickLimit)
	if _, err := quickRequest(req, "light"); err == nil {
		t.Fatal("oversized input dropped")
	}
}
