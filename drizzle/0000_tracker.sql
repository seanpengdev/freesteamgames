CREATE TABLE IF NOT EXISTS tracker_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0,
  snapshot TEXT NOT NULL,
  candidates TEXT NOT NULL DEFAULT '[]',
  last_attempt TEXT NOT NULL,
  refresh_ok INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS activity_totals (
  day TEXT NOT NULL,
  action TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, action)
);
