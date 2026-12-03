CREATE TABLE IF NOT EXISTS activity_breakdowns (
  day TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('tracker_view', 'archive_view', 'game_view', 'claim', 'play')),
  path TEXT NOT NULL,
  store TEXT NOT NULL DEFAULT '' CHECK (store IN ('', 'steam', 'epic', 'gog')),
  game_slug TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  PRIMARY KEY (day, action, path, store, game_slug)
);
