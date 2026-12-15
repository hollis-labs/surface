-- Core Places: named local and SSH remote root folders shared across modules.
CREATE TABLE places (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  path       TEXT NOT NULL,
  host       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
