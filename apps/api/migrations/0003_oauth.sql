-- Public MCP clients. No external metadata fetch or client secret is needed.
CREATE TABLE oauth_clients (
  id TEXT PRIMARY KEY,
  issuer TEXT NOT NULL,
  redirects TEXT NOT NULL,
  can_refresh INTEGER NOT NULL CHECK (can_refresh IN (0, 1)),
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX oauth_clients_age ON oauth_clients(created_at);

-- The random fragment alone cannot authorize a connection. The browser that
-- started it must sign in and approve the exact pending request.
CREATE TABLE oauth_requests (
  request_hash TEXT PRIMARY KEY,
  browser_hash TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  redirect TEXT NOT NULL,
  challenge TEXT NOT NULL,
  state TEXT,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX oauth_requests_client ON oauth_requests(client_id);
CREATE INDEX oauth_requests_expiry ON oauth_requests(expires_at);

-- One grant authorizes one client to draft lessons for one account at one
-- resource. It starts as a short-lived code. Only hashes of secrets persist.
CREATE TABLE oauth_connections (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES oauth_clients(id),
  resource TEXT NOT NULL,
  redirect TEXT NOT NULL,
  challenge TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  access_hash TEXT UNIQUE,
  access_until INTEGER,
  refresh_hash TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX oauth_connections_account ON oauth_connections(account_id);
CREATE INDEX oauth_connections_client ON oauth_connections(client_id);
CREATE INDEX oauth_connections_expiry ON oauth_connections(expires_at);

-- A replay of any spent refresh token invalidates its entire connection.
CREATE TABLE oauth_spent (
  refresh_hash TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES oauth_connections(id) ON DELETE CASCADE
) STRICT;
CREATE INDEX oauth_spent_grant ON oauth_spent(connection_id);
