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

-- Every board so far was made for a bostadsrättsförening. New boards must
-- choose (checked by the app; SQLite can't add a NOT NULL column with a
-- foreign key to a table that has rows).
ALTER TABLE boards ADD COLUMN type_id TEXT REFERENCES board_types(id);
UPDATE boards SET type_id = 'brf';
