-- One pair of phones. The server holds no names, amounts or code: only ciphertext and a hash.
CREATE TABLE IF NOT EXISTS pair (id INTEGER PRIMARY KEY CHECK (id = 1), auth_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, blob TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS records_seq ON records (seq);
-- The edits already stored, so a phone that never heard the answer can send one again without undoing newer work.
CREATE TABLE IF NOT EXISTS applied (rev TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, subscription TEXT NOT NULL, updated INTEGER NOT NULL);
