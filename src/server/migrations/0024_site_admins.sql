-- Who administers the whole site (not a board): may see statistics and
-- remove accounts at /admin. Only a handful of people, so a table of their
-- ids rather than a column on every user. The first one is added with
-- scripts/make-site-admin.mjs.
CREATE TABLE site_admins (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- When the user last logged in (ISO 8601 UTC), for the statistics. Sessions
-- can't tell, since logging out deletes them. NULL: not since this was added.
ALTER TABLE users ADD COLUMN last_login_at TEXT;

-- One row per email the app has sent (or, in development, put in the
-- outbox), for the statistics on /admin: when, and for which board (NULL
-- for account emails such as confirming an address). Nothing about who it
-- went to or what it said.
CREATE TABLE mail_log (
  id INTEGER PRIMARY KEY,
  board_id TEXT REFERENCES boards(id) ON DELETE SET NULL,
  sent_at TEXT NOT NULL
);
CREATE INDEX mail_log_board ON mail_log (board_id);
CREATE INDEX mail_log_sent ON mail_log (sent_at);
