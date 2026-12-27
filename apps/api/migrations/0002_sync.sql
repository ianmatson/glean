-- One current library per account. During a commit, pending holds the proposed
-- block set inside a D1 batch. No request can observe a partial revision.
CREATE TABLE sync_heads (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 0,
  parts TEXT NOT NULL DEFAULT '[]',
  pending TEXT,
  reserved_bytes INTEGER NOT NULL DEFAULT 0 CHECK (reserved_bytes >= 0),
  block_count INTEGER NOT NULL DEFAULT 0 CHECK (block_count >= 0)
) STRICT;

-- A reconnecting device needs its own receipt even after another device saves.
CREATE TABLE sync_receipts (
  account_id TEXT NOT NULL REFERENCES sync_heads(account_id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  receipt TEXT NOT NULL,
  PRIMARY KEY (account_id, device)
) STRICT;

-- A random R2 key belongs to exactly one upload attempt. If a picture is
-- removed and restored while cleanup runs, deleting its old key is safe.
-- Only ready blocks are readable. Current blocks never expire.
CREATE TABLE sync_blocks (
  object_key TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES sync_heads(account_id) ON DELETE CASCADE,
  hash TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 4194304),
  phase TEXT NOT NULL CHECK (phase IN ('writing', 'ready', 'retired')),
  expires INTEGER
) STRICT;
CREATE UNIQUE INDEX sync_available ON sync_blocks(account_id, hash) WHERE phase = 'ready';
CREATE INDEX sync_cleanup ON sync_blocks(account_id, expires);

-- Include in-flight writes and garbage until physical deletion succeeds.
-- Maintain counters in constant time even for thousands of short recordings.
CREATE TRIGGER sync_reserve AFTER INSERT ON sync_blocks BEGIN
  UPDATE sync_heads SET reserved_bytes = reserved_bytes + NEW.bytes, block_count = block_count + 1
    WHERE account_id = NEW.account_id;
END;
CREATE TRIGGER sync_release AFTER DELETE ON sync_blocks BEGIN
  UPDATE sync_heads SET reserved_bytes = reserved_bytes - OLD.bytes, block_count = block_count - 1
    WHERE account_id = OLD.account_id;
END;
