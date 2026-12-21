-- The whole schema, as of the clean start of production (December 2026).
-- Times are ISO 8601 UTC unless said otherwise; *_name columns next to a
-- user id are snapshots, so a record survives the account being removed.

-- Accounts ----------------------------------------------------------------

-- password_hash: "scrypt$N$r$p$salt$key" (see password.server.ts).
-- email_verified_at: when the user confirmed the address is theirs, by
-- following the link sent to it (or by resetting their password through
-- it); NULL while unconfirmed, and again after changing it.
-- last_login_at: for the statistics on /admin; sessions can't tell, since
-- logging out deletes them. NULL until the first login.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  email_verified_at TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Login attempts within the rate-limit window, one row per key per attempt.
-- key is "email:<address>" or "ip:<address>"; attempt_id ties the two rows of
-- one attempt together so they can be removed together.
CREATE TABLE login_attempts (
  attempt_id TEXT NOT NULL,
  key TEXT NOT NULL,
  attempted_at TEXT NOT NULL
);
CREATE INDEX login_attempts_key ON login_attempts (key, attempted_at);

-- Who administers the whole site (not a board): may see statistics and
-- remove accounts at /admin. Only a handful of people, so a table of their
-- ids rather than a column on every user. Granted only with SQL or
-- scripts/make-site-admin.mjs, never from the app.
CREATE TABLE site_admins (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Boards ------------------------------------------------------------------

-- What kind of association a board belongs to: bostadsrättsförening,
-- idrottsförening and so on. A table rather than a fixed list, so more can
-- be added with an INSERT. id is a short fixed code, name the full name,
-- short what is shown in tight places, icon the name of one of the app's
-- icons (scripts/generate-icons.mjs), position the order they are offered in.
CREATE TABLE board_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short TEXT NOT NULL,
  icon TEXT NOT NULL,
  position INTEGER NOT NULL
);
INSERT INTO board_types (id, name, short, icon, position) VALUES
  ('brf', 'Bostadsrättsförening', 'BRF', 'home', 1),
  ('if', 'Idrottsförening', 'IF', 'award', 2),
  ('ab', 'Aktiebolag', 'AB', 'briefcase', 3),
  ('ideell', 'Ideell förening', 'Ideell', 'heart', 4),
  ('ovrig', 'Övrig', 'Övrig', 'users', 5);

-- A board (styrelse) of an association. logo_key and banner_key are keys of
-- files in file storage (see src/server/files), e.g. "bilder/<sha256>.webp",
-- or NULL when not chosen. The logo is kept twice: WebP for pages,
-- PNG (logo_pdf_key) for the PDF.
CREATE TABLE boards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type_id TEXT NOT NULL REFERENCES board_types(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  logo_key TEXT,
  logo_pdf_key TEXT,
  banner_key TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Which accounts belong to which board, and whether they may administer it.
-- title is the member's post on this board, e.g. "Ordförande" or "Kassör";
-- per board, since the same person can hold different posts in different
-- associations.
CREATE TABLE board_memberships (
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (board_id, user_id)
);

-- Board members without an account: they can be marked present and chosen
-- (e.g. as chair) in protocols, but cannot log in. When someone confirms
-- the same email address, they are linked up (see linkUnregistered).
CREATE TABLE board_unregistered_members (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX board_unregistered_members_board ON board_unregistered_members (board_id);
CREATE UNIQUE INDEX board_unregistered_members_email
  ON board_unregistered_members (board_id, email) WHERE email != '';

-- Templates, agendas and protocols ----------------------------------------
--
-- Their points (items) share one shape. type is one of:
--   open, close    opening/closing the meeting, with a timestamp
--   toggle         ja/nej; config.yesText / config.noText say what the
--                  protocol reads for each answer
--   attendance     who is present; config.extraNames for non-members
--   person         a person chosen among those present (e.g. the chair)
--   decision, text
--   next_meeting   the date of the next meeting, decided at this one
--   reviewers      the justerare, chosen among those present, with a
--                  reference to the member so their email can be found;
--                  config.reviewerCount is 1 or 2
-- config is JSON, see src/server/items.ts.

-- Reusable agenda templates, owned by a board.
CREATE TABLE templates (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE template_items (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('open', 'close', 'toggle', 'attendance', 'person', 'decision', 'text', 'next_meeting', 'reviewers')),
  description TEXT NOT NULL DEFAULT '',
  config TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX template_items_template ON template_items (template_id, position);

-- A meeting agenda (dagordning). share_id is the unguessable public link.
-- meeting_at is naive wall-clock time, 'YYYY-MM-DDTHH:MM' (see
-- src/meeting-time.ts); always set.
CREATE TABLE agendas (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  share_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  meeting_at TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX agendas_board ON agendas (board_id, meeting_at);

-- source_item_id: the protocol point this was carried over from (tabled or
-- marked for follow-up), if any. Deliberately no foreign key: it is only
-- used to avoid carrying the same point twice.
CREATE TABLE agenda_items (
  id TEXT PRIMARY KEY,
  agenda_id TEXT NOT NULL REFERENCES agendas(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('open', 'close', 'toggle', 'attendance', 'person', 'decision', 'text', 'next_meeting', 'reviewers')),
  description TEXT NOT NULL DEFAULT '',
  config TEXT NOT NULL DEFAULT '{}',
  source_item_id TEXT
);
CREATE INDEX agenda_items_agenda ON agenda_items (agenda_id, position);
CREATE INDEX agenda_items_source ON agenda_items (source_item_id);

-- Each time a kallelse (the agenda, by email) was sent to the board:
-- recipients is JSON [{"name": "...", "email": "..."}].
CREATE TABLE agenda_calls (
  id TEXT PRIMARY KEY,
  agenda_id TEXT NOT NULL REFERENCES agendas(id) ON DELETE CASCADE,
  sent_at TEXT NOT NULL,
  sent_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  sent_by_name TEXT NOT NULL,
  recipients TEXT NOT NULL
);
CREATE INDEX agenda_calls_agenda ON agenda_calls (agenda_id, sent_at);

-- The minutes of a meeting. Created from an agenda (which stays untouched),
-- at most one per agenda. share_id is its own random public link.
-- closed_at: when the meeting was closed ("Avsluta mötet"); NULL while it
-- is still going on.
-- editor_*: who is writing the ongoing meeting's protocol, one browser tab
-- at a time (editor_session, a random id the tab makes), so two people
-- can't overwrite each other. editor_seen_at is when the tab last checked
-- in, so a tab that was closed stops holding the protocol.
CREATE TABLE protocols (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  agenda_id TEXT UNIQUE REFERENCES agendas(id) ON DELETE SET NULL,
  share_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  meeting_at TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  closed_at TEXT,
  editor_session TEXT,
  editor_user_id TEXT,
  editor_name TEXT,
  editor_seen_at TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX protocols_board ON protocols (board_id, meeting_at);

-- Same shape as agenda_items plus what was recorded at the meeting.
-- value: JSON, see ProtocolValue in src/server/items.ts.
CREATE TABLE protocol_items (
  id TEXT PRIMARY KEY,
  protocol_id TEXT NOT NULL REFERENCES protocols(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('open', 'close', 'toggle', 'attendance', 'person', 'decision', 'text', 'next_meeting', 'reviewers')),
  description TEXT NOT NULL DEFAULT '',
  config TEXT NOT NULL DEFAULT '{}',
  value TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX protocol_items_protocol ON protocol_items (protocol_id, position);

-- Changes made after closing. One row per editing session (from clicking
-- "Redigera protokollet" until done); edited_at is the session's last save.
CREATE TABLE protocol_edits (
  id TEXT PRIMARY KEY,
  protocol_id TEXT NOT NULL REFERENCES protocols(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL,
  edited_at TEXT NOT NULL
);
CREATE INDEX protocol_edits_protocol ON protocol_edits (protocol_id, edited_at);

-- Files attached to a point ("Bilaga 1", "Bilaga 2"…) of an agenda or a
-- protocol: item_kind says which, item_id is the agenda_items or
-- protocol_items row. A protocol gets copies of its agenda's rows when the
-- meeting starts, pointing at the same stored file. They are numbered per
-- meeting in point order, then by position within the point; the number
-- isn't stored. storage_key is the file in file storage
-- ("bilagor/<sha256>"), kept as long as a row points at it. name is the
-- file name as uploaded.
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('agenda', 'protocol')),
  item_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by_name TEXT NOT NULL
);
CREATE INDEX attachments_item ON attachments (item_kind, item_id, position);
CREATE INDEX attachments_storage_key ON attachments (storage_key);

-- Justering: a closed protocol is sent to its justerare (and its chair, who
-- signs too), one row per person per round. Sending again starts a new
-- round; only the latest round counts. role says why they were sent it.
-- content_hash is a fingerprint of the protocol as sent, so an approval is
-- known to be of exactly that content. member is a MemberRef
-- ("user:<id>" or "unregistered:<id>"); name and email are as they were
-- when sent. signature is the clean SVG given when approving (see
-- src/signature.ts), NULL while pending or declined. The emailed link is a
-- 'review' token in email_tokens with this row's id as subject.
CREATE TABLE protocol_reviews (
  id TEXT PRIMARY KEY,
  protocol_id TEXT NOT NULL REFERENCES protocols(id) ON DELETE CASCADE,
  round INTEGER NOT NULL,
  member TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('reviewer', 'chair', 'both')),
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  comment TEXT NOT NULL DEFAULT '',
  signature TEXT,
  decided_at TEXT,
  sent_at TEXT NOT NULL,
  sent_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  sent_by_name TEXT NOT NULL
);
CREATE INDEX protocol_reviews_protocol ON protocol_reviews (protocol_id, round);

-- Email -------------------------------------------------------------------

-- Emails "sent" in development, where nothing leaves the machine; shown at
-- /utkorg. In production mail goes through the provider and nothing is
-- stored here.
CREATE TABLE outbox (
  id TEXT PRIMARY KEY,
  to_address TEXT NOT NULL,
  subject TEXT NOT NULL,
  text TEXT NOT NULL,
  html TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX outbox_created ON outbox (created_at);

-- One-time links sent by email: confirming an address ('verify'), resetting
-- a password ('reset') and reviewing a protocol ('review'). Only a hash of
-- the token is stored, so the database alone can't be used to follow a link.
-- subject_id is what the link is about (a user id, a review id), email the
-- address it was sent to.
CREATE TABLE email_tokens (
  token_hash TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset', 'review')),
  subject_id TEXT NOT NULL,
  email TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX email_tokens_subject ON email_tokens (purpose, subject_id);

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
