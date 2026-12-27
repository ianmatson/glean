import type { D1Database } from '@cloudflare/workers-types'

export type Account = { id: string; email: string }
export const codeLifetime = 10 * 60
export const resendDelay = 60
const hour = 3600
const day = 24 * hour
export const sessionLifetime = 180 * day

// A small pilot shares a sending domain with no other service. Bound outbound
// traffic globally as well as per recipient, regardless of the requesting IP.
const hourlyPerAddress = 6
const dailyTotal = 90

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export function randomToken() {
  return hex(crypto.getRandomValues(new Uint8Array(32)))
}

function randomCode() {
  // Rejection sampling keeps every six-digit value equally likely.
  const range = 1_000_000
  const limit = Math.floor(2 ** 32 / range) * range
  let value: number
  do {
    value = crypto.getRandomValues(new Uint32Array(1))[0]!
  } while (value >= limit)
  return String(value % range).padStart(6, '0')
}

async function digest(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return hex(new Uint8Array(hash))
}

function seconds() {
  return Math.floor(Date.now() / 1000)
}

export async function issueCode(db: D1Database, email: string) {
  const now = seconds()
  const browser = randomToken()
  const code = randomCode()
  // A copy of the database alone cannot be used to check a guess at a code.
  const [address, key, verifier] = await Promise.all([digest(email), digest(browser), digest(browser + ':' + code)])

  // D1 executes the batch in one transaction. Parallel requests can't both
  // pass the cooldown. Only an accepted resend invalidates the previous code.
  const results = await db.batch([
    db.prepare('DELETE FROM sign_in_codes WHERE sent_at <= ?').bind(now - day),
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    db.prepare(`
      INSERT INTO sign_in_codes (browser_hash, address_hash, verifier, sent_at)
      SELECT ?1, ?2, ?3, ?4
      WHERE NOT EXISTS (SELECT 1 FROM sign_in_codes WHERE address_hash = ?2 AND sent_at > ?5)
        AND (SELECT COUNT(*) FROM sign_in_codes WHERE address_hash = ?2 AND sent_at > ?6) < ?7
        AND (SELECT COUNT(*) FROM sign_in_codes) < ?8
    `).bind(key, address, verifier, now, now - resendDelay, now - hour, hourlyPerAddress, dailyTotal),
    db.prepare(`
      UPDATE sign_in_codes SET verifier = NULL
      WHERE address_hash = ?1 AND browser_hash <> ?2 AND verifier IS NOT NULL
        AND EXISTS (SELECT 1 FROM sign_in_codes WHERE browser_hash = ?2)
    `).bind(address, key),
  ])
  if (results[2]!.meta.changes === 1) return { code, browser, key } as const
  const limit = await db.prepare(`
    SELECT MAX(
      COALESCE(MAX(sent_at) FILTER (WHERE address_hash = ?1) + ?2, 0),
      CASE WHEN COUNT(*) FILTER (WHERE address_hash = ?1 AND sent_at > ?3) >= ?4
        THEN MIN(sent_at) FILTER (WHERE address_hash = ?1 AND sent_at > ?3) + ?5 ELSE 0 END,
      CASE WHEN COUNT(*) >= ?6 THEN MIN(sent_at) + ?7 ELSE 0 END
    ) AS retry_at FROM sign_in_codes
  `).bind(address, resendDelay, now - hour, hourlyPerAddress, hour, dailyTotal, day).first<number>('retry_at')
  return { retryAfter: Math.max(1, (limit ?? now + resendDelay) - now) } as const
}

export async function cancelCode(db: D1Database, key: string) {
  // Delivery errors still count against the budget. Never authorize a code
  // after an ambiguous provider response.
  await db.prepare('UPDATE sign_in_codes SET verifier = NULL WHERE browser_hash = ?').bind(key).run()
}

export async function verifyCode(db: D1Database, email: string, browser: string, code: string) {
  const now = seconds()
  const [address, key, verifier] = await Promise.all([digest(email), digest(browser), digest(browser + ':' + code)])
  // Checking and spending a code in separate statements permits replay. A
  // wrong guess spends one attempt. A correct guess consumes the verifier.
  const accepted = await db.prepare(`
    UPDATE sign_in_codes
    SET attempts_left = attempts_left - 1,
        verifier = CASE WHEN verifier = ?1 THEN NULL ELSE verifier END
    WHERE browser_hash = ?2 AND address_hash = ?3
      AND verifier IS NOT NULL AND attempts_left > 0 AND sent_at > ?4
    RETURNING verifier IS NULL AS accepted
  `).bind(verifier, key, address, now - codeLifetime).first<number>('accepted')
  return accepted === 1
}

export async function signIn(db: D1Database, email: string, previous: string | undefined) {
  const token = randomToken()
  const now = seconds()
  const statements = [
    db.prepare(`
      INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?)
      ON CONFLICT (email) DO NOTHING
    `).bind(crypto.randomUUID(), email, now),
    db.prepare(`
      INSERT INTO sessions (token_hash, account_id, expires_at)
      SELECT ?, id, ? FROM accounts WHERE email = ?
      RETURNING account_id
    `).bind(await digest(token), now + sessionLifetime, email),
  ]
  if (previous) statements.push(db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await digest(previous)))
  const result = await db.batch<{ account_id: string }>(statements)
  const id = result[1]?.results[0]?.account_id
  if (!id) throw new Error('Could not start a session')
  return { token, account: { id, email } }
}

// Sync requests only need the opaque owner. Keep the mailbox out of the
// media path, including the database results returned to the Worker.
export async function sessionOwner(db: D1Database, token: string) {
  return db.prepare('SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(await digest(token), seconds()).first<string>('account_id')
}

export async function currentAccount(db: D1Database, token: string) {
  return db.prepare(`
    SELECT accounts.id, accounts.email FROM sessions
    JOIN accounts ON accounts.id = sessions.account_id
    WHERE token_hash = ? AND expires_at > ?
  `).bind(await digest(token), seconds()).first<Account>()
}

export async function signOut(db: D1Database, token: string, accountId: string) {
  // An offline sign-out can arrive after a different account signed in.
  const result = await db.prepare('DELETE FROM sessions WHERE token_hash = ? AND account_id = ?')
    .bind(await digest(token), accountId).run()
  return result.meta.changes === 1
}
