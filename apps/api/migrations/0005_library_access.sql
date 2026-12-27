-- Only explicit consent to full access can activate a connection. Old
-- requests, codes and tokens expire unused, including any minted by an
-- older Worker during rollout. Keep client registrations for reconnection.
ALTER TABLE oauth_requests ADD COLUMN library_access INTEGER NOT NULL DEFAULT 0
  CHECK (library_access IN (0, 1));
ALTER TABLE oauth_connections ADD COLUMN library_access INTEGER NOT NULL DEFAULT 0
  CHECK (library_access IN (0, 1));
