-- Only verified addresses become accounts. Lesson data stays in IndexedDB.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_account ON sessions(account_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

-- Each row also counts against delivery limits, even after the code is spent.
-- The secret paired with a code lives only in the requesting browser's cookie.
CREATE TABLE sign_in_codes (
  browser_hash TEXT PRIMARY KEY,
  address_hash TEXT NOT NULL,
  verifier TEXT,
  attempts_left INTEGER NOT NULL DEFAULT 5 CHECK (attempts_left BETWEEN 0 AND 5),
  sent_at INTEGER NOT NULL
) STRICT;
CREATE INDEX code_history ON sign_in_codes(address_hash, sent_at);
CREATE INDEX code_age ON sign_in_codes(sent_at);
