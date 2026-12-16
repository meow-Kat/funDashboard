CREATE TABLE IF NOT EXISTS votes (
  side TEXT PRIMARY KEY CHECK (side IN ('bull', 'bear')),
  count INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO votes (side, count) VALUES ('bull', 0);
INSERT OR IGNORE INTO votes (side, count) VALUES ('bear', 0);
