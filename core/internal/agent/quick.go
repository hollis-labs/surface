package agent

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"os"
	"strings"

	"github.com/hollis-labs/libs/llm/core/llmcontracts"
	"github.com/hollis-labs/libs/llm/core/llmtypes"
	nanite "github.com/hollis-labs/nanite/agent"
	"github.com/hollis-labs/nanite/agent/authored"
	"github.com/hollis-labs/nanite/agent/providers"
)

const quickLimit = 8000
const quickPolicy = "surface.quick-chat.v1"

func quickTurn(raw json.RawMessage) bool {
	var in struct {
		Quick bool `json:"surface_quick"`
	}
	return json.Unmarshal(raw, &in) == nil && in.Quick
}

// Only an explicitly configured pair of single-use, unauthenticated loopback
// models can opt in. Never substitute a model for a gateway or other agents.
type quickProvider struct {
	llmcontracts.Provider
	small llmcontracts.Provider
	model string
}

func localChat(raw []byte) (llmcontracts.Provider, string, error) {
	cfg, err := authored.ParseProviders(raw)
	if err != nil {
		return nil, "", err
	}
	use := cfg.Use["chat"]
	spec := cfg.Named[use.Provider]
	u, err := url.Parse(spec.BaseURL)
	if err != nil || len(cfg.Named) != 1 || len(cfg.Use) != 1 || use.Model == "" || spec.Auth != "none" || spec.Wire != "openai-chat" || spec.KeyEnv != "" || spec.KeyRef != "" || u.Scheme != "http" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || !net.ParseIP(u.Hostname()).IsLoopback() || u.Port() == "" || u.Path != "/v1" {
		return nil, "", errors.New("quick chat requires a local chat model")
	}
	p, err := providers.NewNamed(spec, providers.Options{})
	return p, use.Model, err
}

func configuredQuickChat(raw []byte) (*quickProvider, error) {
	file := os.Getenv("SURFACE_AGENT_QUICK_PROVIDERS_FILE")
	if file == "" {
		return nil, nil
	}
	normal, _, err := localChat(raw)
	if err != nil {
		return nil, err
	}
	smallRaw, _, err := appProviders(file)
	if err != nil {
		return nil, err
	}
	small, model, err := localChat(smallRaw)
	if err != nil {
		return nil, err
	}
	return &quickProvider{normal, small, model}, nil
}

// Keep Nanite's conversation and standing instructions. The small model
// receives only recent text, with no tool schemas, reasoning or tool results.
// The normal provider still serves full turns and compaction.
func (p *quickProvider) StreamChat(ctx context.Context, req llmtypes.ChatRequest) (<-chan llmtypes.StreamEvent, error) {
	policy := nanite.ToolPolicyFromContext(ctx)
	if policy == nil || !policy.Restricted || policy.ID != quickPolicy {
		return p.Provider.StreamChat(ctx, req)
	}
	quick, err := quickRequest(req, p.model)
	if err != nil {
		return nil, err
	}
	return p.small.StreamChat(ctx, quick)
}

func quickRequest(req llmtypes.ChatRequest, model string) (llmtypes.ChatRequest, error) {
	out := llmtypes.ChatRequest{Model: model, MaxTokens: min(768, req.MaxTokens),
		SystemPrompt: req.EffectiveSystemPrompt() + "\n\nQuick chat is active for this reply. Answer directly using the recent text conversation. You cannot run tools or inspect the app here. If an action is needed, ask the user to select Full tools."}
	if out.MaxTokens <= 0 {
		out.MaxTokens = 768
	}
	size := 0
	for i := len(req.Messages) - 1; i >= 0 && len(out.Messages) < 12; i-- {
		msg := req.Messages[i]
		if msg.Role != "assistant" && msg.Role != "user" {
			continue
		}
		content := msg.Content
		if len(msg.ContentBlocks) > 0 {
			var parts []string
			for _, b := range msg.ContentBlocks {
				if b.Type == "text" {
					parts = append(parts, b.Text)
				}
			}
			content = strings.Join(parts, "\n")
		}
		if strings.TrimSpace(content) == "" {
			continue
		}
		size += len(content)
		if size > quickLimit {
			break
		}
		out.Messages = append([]llmtypes.ChatMessage{{Role: msg.Role, Content: content}}, out.Messages...)
	}
	for len(out.Messages) > 0 && out.Messages[0].Role != "user" {
		out.Messages = out.Messages[1:]
	}
	if len(out.Messages) == 0 || out.Messages[len(out.Messages)-1].Role != "user" {
		return out, errors.New("this message needs a larger context. Choose Full tools and send it again")
	}
	return out, nil
}
