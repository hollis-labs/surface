package agent

import (
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/hollis-labs/surface/core/internal/agent/profile"

	"github.com/hollis-labs/libs/agent/agentdir"
	"github.com/hollis-labs/libs/agent/chat"
	libreflex "github.com/hollis-labs/libs/agent/core/reflexes"
	"github.com/hollis-labs/libs/agent/steer"
	"github.com/hollis-labs/libs/llm/core/llmcontracts"
	nanite "github.com/hollis-labs/nanite/agent"
	"github.com/hollis-labs/nanite/chatrunner"
)

// The Nanite runner for the conversation wire: the app's agent is a Nanite agent opened in
// this process, behind the same wire the scripted runner exercises.
//
// What is Surface's and what is Nanite's:
//
//   - The agent's standing instructions are authored files in its agent directory
//     (agent.md, host.yaml), kept beside the app's agent config. Surface writes a starter
//     the first time and never again: the files are the owner's to edit.
//   - Its run-time state (conversations, the lock) is under the app's data directory.
//   - Its tools are the app's, run here, with the app's levels. Nanite's own tool groups
//     are off unless the agent config turns some on.
//   - What is in front of the owner is Surface's context block, written for each turn and
//     placed in one slot for that turn only. Layout and slot instructions travel in it.
//   - The model, the gateway and the key file are the ones in the app's agent config.

// RunnerNanite names the Nanite runner.
const RunnerNanite = "nanite"

//go:embed seat/agent.md seat/host.yaml
var seatFiles embed.FS

// AgentDir is the authored directory of the app's agent: <agents.dir>/<app>, where
// agents.dir defaults to agents/ beside the agent config file.
func (c FileConfig) AgentDir(app string) string {
	dir := c.Agents.Dir
	if v := os.Getenv("SURFACE_AGENTS_DIR"); v != "" {
		dir = v
	}
	if rest, ok := strings.CutPrefix(dir, "~/"); ok {
		if home, err := os.UserHomeDir(); err == nil {
			dir = filepath.Join(home, rest)
		}
	}
	if dir == "" {
		base := c.Path
		if base == "" {
			base = ConfigPath(app)
		}
		if base == "" {
			return ""
		}
		dir = filepath.Join(filepath.Dir(base), "agents")
	}
	return filepath.Join(dir, app)
}

// plantSeat writes the starter agent directory when there is none. An existing directory
// is left exactly as it is.
func plantSeat(dir, app string) (bool, error) {
	if _, err := os.Stat(dir); err == nil {
		return false, nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return false, err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return false, err
	}
	for _, name := range []string{"agent.md", "host.yaml"} {
		raw, err := seatFiles.ReadFile("seat/" + name)
		if err != nil {
			return false, err
		}
		body := strings.ReplaceAll(string(raw), "{{app}}", app)
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600); err != nil {
			return false, err
		}
	}
	return true, nil
}

// builtinGroups is the agent config's list of Nanite tool groups, checked. None by default.
func builtinGroups(names []string) ([]nanite.BuiltinGroup, error) {
	known := map[string]nanite.BuiltinGroup{}
	var all []string
	for _, g := range nanite.AllBuiltins() {
		known[string(g)] = g
		all = append(all, string(g))
	}
	out := []nanite.BuiltinGroup{}
	for _, n := range names {
		n = strings.ToLower(strings.TrimSpace(n))
		if n == "all" {
			return nanite.AllBuiltins(), nil
		}
		g, ok := known[n]
		if !ok {
			return nil, fmt.Errorf("agent: no built-in tool group %q (known: %s, or all)", n, strings.Join(all, ", "))
		}
		out = append(out, g)
	}
	return out, nil
}

// asks is which tool a routing rule marked ask-first for the turn in progress, by
// conversation. A rule that is not automatic tells the agent what was asked; the call it
// then makes asks the owner first, whatever the tool's level.
type asks struct {
	mu sync.Mutex
	by map[string]string
}

func (a *asks) set(conversation, tool string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.by == nil {
		a.by = map[string]string{}
	}
	if tool == "" {
		delete(a.by, conversation)
		return
	}
	a.by[conversation] = tool
}

func (a *asks) has(conversation, tool string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return tool != "" && a.by[conversation] == tool
}

// gatewayOf is the config's model gateway for Nanite's built-in providers, or the zero
// Gateway (each provider's own endpoint) when it names none.
func gatewayOf(c FileConfig) nanite.Gateway {
	if c.GatewayURL == "" || c.KeyFile == "" {
		return nanite.Gateway{}
	}
	return nanite.Gateway{BaseURL: c.GatewayURL, KeyRef: "file://" + c.KeyFile, Auth: "bearer"}
}

// openNanite opens the app's agent as a Nanite agent with the app's tools.
func (s *Service) openNanite(ctx context.Context, w *wire) (*chatrunner.Runner, error) {
	if s.cfgErr != nil {
		return nil, fmt.Errorf("agent: config: %w", s.cfgErr)
	}
	c := s.cfg
	providersPath := c.ProvidersPath(s.k.DataDir())
	providersRaw, chatSelected, err := appProviders(providersPath)
	if err != nil {
		// Logged when the agent opened; the gateway, if any, serves meanwhile.
		providersRaw, chatSelected = nil, false
	}
	if !chatSelected && (c.Model == "" || c.GatewayURL == "" || c.KeyFile == "") {
		return nil, fmt.Errorf("agent: the nanite runner needs model, gateway_url and key_file in %s, or a providers file that selects use.chat (%s)", ConfigPath(s.k.AppName()), providersPath)
	}
	dir := c.AgentDir(w.agent)
	if dir == "" {
		return nil, errors.New("agent: no place for the agent directory; set agents.dir in the agent config")
	}
	planted, err := plantSeat(dir, w.agent)
	if err != nil {
		return nil, fmt.Errorf("agent: agent directory %s: %w", dir, err)
	}
	if planted {
		s.log.Info("wrote a starter agent directory; it is yours to edit", "dir", dir)
	}
	groups, err := builtinGroups(c.Builtins)
	if err != nil {
		return nil, err
	}
	// With module profiles the agent opens on a staged directory: the seat, with the active
	// profile over it, written again before each turn (profiles.go).
	open := dir
	// The app's providers file reaches the runner only through the staged directory, so it
	// turns staging on too.
	if len(s.prof.order) > 0 || len(s.modules) > 0 || providersRaw != nil {
		s.prof.seat, s.prof.stage = dir, s.stageDir(w.agent)
		if err = s.stageProfile(ProfileChoice{Why: "default"}); err != nil {
			s.prof.stage = ""
			return nil, fmt.Errorf("agent: staged agent directory: %w", err)
		}
		open = s.prof.stage
		groups = s.profileBuiltins(groups)
		s.log.Info("module agent profiles are on", "profiles", s.prof.order, "staged", open)
	}
	// Nanite takes the model from host.yaml, or from this variable when the file names
	// none (the starter names none): the app's agent config stays the one place it is set.
	if os.Getenv("NANITE_DEFAULT_MODEL") == "" && c.Model != "" {
		_ = os.Setenv("NANITE_DEFAULT_MODEL", c.Model)
	}
	compact, keep, effectiveCompact, effectiveKeep, err := naniteCompactionFallback(open)
	if err != nil {
		return nil, fmt.Errorf("agent: host config: %w", err)
	}
	contextBudget, err := s.naniteContextBudget(open)
	if err != nil {
		return nil, fmt.Errorf("agent: context budget: %w", err)
	}
	// host.yaml is the seat's whatever is staged over it.
	tether, mailbox, err := s.naniteMailbox(dir)
	if err != nil {
		return nil, err
	}
	var normal llmcontracts.Provider
	if fast, problem := configuredQuickChat(providersRaw); problem != nil {
		s.log.Warn("quick chat disabled: check local provider settings")
	} else if fast != nil && c.FrontDesk == nil && c.GatewayURL == "" {
		normal = fast
		w.quickModel = fast.model
	}
	db := s.k.DB()
	r, err := chatrunner.Open(ctx, chatrunner.Options{
		Mailbox: mailbox,
		Agent: nanite.Options{
			Provider: normal,
			Dir:      open,
			// Keep runtime state and tool approvals outside the authored/staged directory.
			DataDir:         filepath.Join(s.k.DataDir(), "agents", w.agent),
			GlobalSkillsDir: "-",
			// The key is a reference to the file; Nanite reads it when it calls the gateway.
			// Without one, the built-in providers go to their own endpoints; the app's
			// providers file is what routes chat then.
			Gateway:           gatewayOf(c),
			Logger:            s.log.With("part", "nanite"),
			Builtins:          groups,
			MaxOutputTokens:   c.MaxTokens,
			MaxSteps:          c.MaxSteps,
			AutoApprove:       c.AutoApprove,
			CompactAt:         compact,
			CompactKeepTokens: keep,
			SlotBudgets:       naniteSlotBudgets(contextBudget),
			Steering:          s.naniteSteering(),
			// The agent's own Tether address (host.yaml identity.tether), when it has one.
			Tether: tether,
		},
		TurnProfile: func(ctx context.Context, turn chat.Turn) (string, map[string]string, error) {
			var meta struct {
				AgentDir string `json:"surface_agent_dir"`
			}
			if decodeErr := json.Unmarshal(turn.Meta, &meta); decodeErr != nil && len(turn.Meta) > 0 {
				return "", nil, decodeErr
			}
			return meta.AgentDir, nil, nil
		},
		// The owner's pinned context's tool allowlist, for each new root turn (turntools.go).
		TurnTools: s.turnTools(func() bool { return w.nanite != nil && w.nanite.Agent().Capabilities().ToolPolicy }),
		// The turn's context changes every turn: user_context goes in the turn, so the system
		// prefix (and the prompt cache) holds. The agent's authored context files stay in
		// context, in the system prefix.
		ContextSlot:       nanite.SlotUserContext,
		Desk:              c.FrontDesk.options(),
		ResumeInterrupted: c.FrontDesk != nil && c.FrontDesk.ResumeInterrupted,
		Tools:             s.runnerTools(),
		Observe: func(ctx context.Context, id string, turn chat.Turn, run chat.Run) error {
			if w.svc == nil {
				return errors.New("agent: chat service is not ready")
			}
			// Resumed turns bypass TurnProfile and use their persisted snapshot.
			// Refresh it before Observe starts consuming the resumed run.
			if w.nanite != nil {
				held, heldErr := w.nanite.Interrupted(ctx, id)
				if heldErr != nil {
					return heldErr
				}
				if held != nil {
					if touchErr := profile.TouchBinding(filepath.Join(s.k.DataDir(), "agents", "bindings"), held.AgentDir); touchErr != nil {
						return touchErr
					}
				}
			}
			id = originalChatID(id)
			// The agent's own mail is shown in the conversation in front.
			id, turn, mailErr := w.mailboxDisplay(ctx, id, turn)
			if mailErr != nil {
				return mailErr
			}
			turn.ConversationID = id
			return w.svc.Observe(ctx, id, turn, s.watchWireRun(turn, run, w.agent, s.cfg.Model))
		},
		Situation: func(turn chat.Turn) steer.Situation { return s.steerSituation(context.Background(), turn.Text) },
		OnSteered: func(_ string, event nanite.Steered) {
			s.launchEvent(func() { s.applySteered(event.Fired, event.Actions) })
		},
		Ask: func(_ context.Context, call chatrunner.Call) bool {
			return w.asks.has(originalChatID(call.ConversationID), call.Tool)
		},
		Granted: func(ctx context.Context, call chatrunner.Call) bool {
			ok, gerr := granted(ctx, db, w.agent, call.Tool)
			if gerr != nil {
				s.log.Warn("standing approvals not read; asking", "err", gerr)
			}
			return ok
		},
	})
	if err != nil {
		if s.prof != nil {
			s.prof.stage = ""
		}
		return nil, fmt.Errorf("agent: nanite: %w", err)
	}
	if err := s.putSystemText(r.Agent()); err != nil {
		_ = r.Close()
		return nil, fmt.Errorf("agent: system text: %w", err)
	}
	// Recheck after open: the authored files may have changed while the runner opened.
	// Report a shortfall explicitly instead of leaving the first turn to reveal it.
	if needed, checkErr := s.naniteContextBudget(open); checkErr != nil {
		s.log.Warn("authored context budget could not be verified", "err", checkErr)
	} else if available := r.Agent().SlotBudget(nanite.SlotContext); needed > available {
		s.log.Warn("authored context exceeds the Nanite context budget; restart to resize",
			"needed_tokens", needed, "budget_tokens", available, "turn_tokens", naniteContextTokens)
	}
	info, infoErr := r.Agent().Info(ctx)
	if infoErr != nil {
		s.log.Warn("daily token budget could not be read", "err", infoErr)
	}
	if mailbox != nil {
		s.log.Info("the agent reads its own Tether mail", "address", r.Agent().TetherURN(), "tether", s.cfg.Mailbox.URL)
	}
	s.log.Info("the agent is a Nanite agent", "dir", dir, "tools", len(s.toolBindings()), "builtins", len(groups),
		"compact_at", effectiveCompact, "compact_keep_tokens", effectiveKeep, "context_tokens", contextBudget, "auto_approve", c.AutoApprove, "daily_token_budget", info.Definition.Profile.Runtime.DailyTokenBudget)
	return r, nil
}

// naniteContextBudget is room for the authored context files (the turn's block has its own
// slot, user_context).
// Profiles switch on the same runner, so reserve the largest loaded profile rather
// than only the initially staged seat. This does not enlarge Surface's turn block.
func (s *Service) naniteContextBudget(dir string) (int, error) {
	snapshot, err := agentdir.Load(dir)
	if err != nil {
		return 0, err
	}
	// Include entry headings and separators, with room for Nanite's rendering.
	fileBytes := func(name, body string) int { return len(name) + len(body) + 100 }
	seatBytes := 0
	for _, f := range snapshot.Context {
		seatBytes += fileBytes(f.Name, f.Body)
	}
	profileBytes := 0
	if s.prof != nil {
		for _, p := range s.prof.all {
			n := 0
			for _, f := range p.Context {
				n += fileBytes("profile."+f.Name, f.Text)
			}
			profileBytes = max(profileBytes, n)
		}
	}
	return (seatBytes + profileBytes + len(s.systemText()) + 100 + 3) / 4, nil
}

// systemText is agent.json's optional extra standing instructions, for the app's agent.
func (s *Service) systemText() string {
	return strings.TrimSpace(s.cfg.System)
}

// putSystemText puts the app agent's extra standing instructions in Nanite's context slot,
// with the authored context files: static text, so it stays in the system prefix, byte-identical
// from turn to turn. A seat takes none.
func (s *Service) putSystemText(a *nanite.Agent) error {
	text := s.systemText()
	if text == "" {
		return nil
	}
	return a.Slots().Owner("surface").Put(nanite.SlotContext, nanite.SlotEntry{Key: "system", Content: text})
}

// naniteSlotBudgets are the turn block's budget and, when there are authored context files,
// theirs (Nanite takes no zero budget).
func naniteSlotBudgets(contextBudget int) map[nanite.SlotName]int {
	budgets := map[nanite.SlotName]int{nanite.SlotUserContext: naniteContextTokens}
	if contextBudget > 0 {
		budgets[nanite.SlotContext] = contextBudget
	}
	return budgets
}

// naniteCompactionFallback supplies Surface defaults only for missing settings.
// Zero options leave authored values to Nanite's own host.yaml loading.
func naniteCompactionFallback(dir string) (compact, keep, effectiveCompact, effectiveKeep int, err error) {
	snapshot, err := agentdir.Load(dir)
	if err != nil {
		return 0, 0, 0, 0, err
	}
	if snapshot.Profile.Runtime.CompactAt == 0 {
		compact = 110000
	}
	if snapshot.Profile.Runtime.CompactKeepTokens == 0 {
		keep = 22000
	}
	effectiveCompact = snapshot.Profile.Runtime.CompactAt
	if effectiveCompact == 0 {
		effectiveCompact = compact
	}
	effectiveKeep = snapshot.Profile.Runtime.CompactKeepTokens
	if effectiveKeep == 0 {
		effectiveKeep = keep
	}
	return compact, keep, effectiveCompact, effectiveKeep, nil
}

// runnerTools is the app's tools as the runner takes them: the same list, levels and
// approver the engine gets.
func (s *Service) runnerTools() []chatrunner.Tool {
	var out []chatrunner.Tool
	seen := map[string]bool{}
	for _, t := range s.toolBindings() {
		if seen[t.Name] {
			continue
		}
		seen[t.Name] = true
		schema, err := json.Marshal(t.InputSchema)
		if err != nil {
			schema = json.RawMessage(`{"type":"object"}`)
		}
		run := t.Run
		timeout := 5 * time.Minute
		if waitsForOwner(t) {
			timeout = 70 * time.Minute
		}
		out = append(out, chatrunner.Tool{Name: t.Name, Description: t.Description, InputSchema: schema,
			Level: chatrunner.Level(t.Level),
			Run: func(ctx context.Context, call nanite.ToolCall) (nanite.ToolResult, error) {
				ctx, cancel := context.WithTimeout(ctx, timeout)
				defer cancel()
				input := call.Input
				if len(input) == 0 {
					input = json.RawMessage(`{}`)
				}
				text, err := run(ctx, input)
				if err != nil {
					// A failed call is the model's to read and recover from, not the turn's end.
					return nanite.ToolResult{Text: err.Error(), IsError: true}, nil //nolint:nilerr // the error is the tool's result
				}
				return nanite.ToolResult{Text: text}, nil
			}})
	}
	return out
}

// granted reports a kept standing approval for a tool.
func granted(ctx context.Context, db *sql.DB, agent, tool string) (bool, error) {
	if tool == "" {
		return false, nil
	}
	var n int
	err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM agent_grants WHERE agent = ? AND tool = ?`, agent, tool).Scan(&n)
	return n > 0, err
}

// naniteHistory is the conversation so far as the reflexes see it, most recent first, read
// from the agent's own history.
func (w *wire) naniteHistory(ctx context.Context, conversation string) []libreflex.MessageSignal {
	id, err := w.naniteChatID(ctx, conversation)
	if err != nil {
		return nil
	}
	c, err := w.nanite.Agent().EnsureConversation(ctx, w.nanite.ConversationOf(id))
	if err != nil {
		return nil // history unavailable
	}
	hist, err := c.History(ctx)
	if err != nil {
		return nil
	}
	var prior []libreflex.MessageSignal
	for i := len(hist) - 1; i >= 0 && len(prior) < 40; i-- {
		m := hist[i]
		var text []string
		var tools []string
		for _, b := range m.Blocks {
			switch b.Type {
			case "text":
				// The turn's context rides in front of the owner's message; it is not what they said.
				if b.Name != nanite.TurnContextBlock {
					text = append(text, b.Text)
				}
			case "tool_use":
				tools = append(tools, b.Name)
			}
		}
		if m.Role == "user" && len(text) == 0 {
			continue // tool results only
		}
		prior = append(prior, libreflex.MessageSignal{Role: m.Role, Content: strings.Join(text, "\n"), CreatedAt: m.CreatedAt.UTC().Format(time.RFC3339),
			ToolCalls: len(tools), ToolNames: tools})
	}
	return prior
}

// TopicCompacted reports successful Nanite compaction on the app bus.
const TopicCompacted = "agent.compacted"

// Tools with an owner-facing timeout may wait longer than ordinary calls.
func waitsForOwner(t ToolBinding) bool {
	props, _ := t.InputSchema["properties"].(map[string]any)
	_, ok := props["timeout_seconds"]
	return ok
}
