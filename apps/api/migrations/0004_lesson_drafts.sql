-- Drafts are a private inbox, separate from the synced library. Clearing the
-- content on approval keeps only a retry receipt until the original expiry.
CREATE TABLE lesson_drafts (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  content TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  lease TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  UNIQUE (account_id, fingerprint)
) STRICT;
CREATE INDEX drafts_inbox ON lesson_drafts(account_id, created_at DESC) WHERE content IS NOT NULL;
CREATE INDEX drafts_age ON lesson_drafts(expires_at);
