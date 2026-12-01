-- Owner pins: which saved context is active where. One pin per scope; only
-- conversation scope and the until-unpinned lifetime exist so far.
CREATE TABLE agent_context_pins (
    id TEXT PRIMARY KEY,
    context TEXT NOT NULL,
    scope_kind TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    lifetime TEXT NOT NULL,
    origin TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (scope_kind, scope_id)
);

CREATE INDEX agent_context_pins_context ON agent_context_pins (context);
