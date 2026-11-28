CREATE TABLE agent_contexts (
    name TEXT PRIMARY KEY,
    revision TEXT NOT NULL,
    body TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE agent_context_backups (
    name TEXT NOT NULL,
    revision TEXT NOT NULL,
    body TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT NOT NULL,
    reason TEXT NOT NULL,
    PRIMARY KEY (name, revision)
);
