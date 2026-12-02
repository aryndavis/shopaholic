// Invite-only sign-in with an emailed 6-digit code, then a session cookie.
// Only hashes of codes, session tokens, Shortcut keys and networks are stored, so a database leak can't be used to
// sign in or to tell who asked for a code from where.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { asServer } from './db.ts'

export const COOKIE = 'shopaholic_session'
export const SESSION_DAYS = 60
export const CODE_MINUTES = 10

/**
 * Limits on asking for and guessing codes. They're per network as well as per email, so someone who knows your
 * email can't use up your codes from their own connection and lock you out.
 */
export const LIMITS = {
  attemptsPerCode: 5,
  codesPerEmailAndNetworkPerHour: 5,
  codesPerNetworkPerHour: 20,
  codesPerEmailPerDay: 30,
  // At most this many wrong guesses for one email in a day, so guessing a 6-digit code stays out of reach.
  wrongGuessesPerEmailPerDay: 25,
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const codeHash = (email: string, code: string) => sha256(`code:${email}:${code}`)
const networkHash = (ip: string) => sha256(`network:${ip}`)

export const normalizeEmail = (email: string) => email.trim().toLowerCase()
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

/**
 * Starts a sign-in and returns the code to email, or null. Null means the email isn't invited or a limit was hit;
 * the API answers the same way either way, so the form can't be used to find out who has an account. Earlier codes
 * stay valid until they expire, so a flood of requests can't cancel the one you're typing.
 */
export async function requestCode(rawEmail: string, ip: string): Promise<{ email: string; code: string } | null> {
  const email = normalizeEmail(rawEmail)
  if (!EMAIL.test(email)) return null
  const network = networkHash(ip)
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  return asServer(async (q) => {
    const [user] = await q<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])
    if (!user) return null
    const [counts] = await q<{ pair: number; network: number; day: number }>(
      `SELECT count(*) FILTER (WHERE user_id = $1 AND ip_hash = $2 AND created_at > now() - interval '1 hour')::int AS pair,
              count(*) FILTER (WHERE ip_hash = $2 AND created_at > now() - interval '1 hour')::int AS network,
              count(*) FILTER (WHERE user_id = $1 AND created_at > now() - interval '1 day')::int AS day
       FROM login_codes WHERE created_at > now() - interval '1 day'`,
      [user.id, network],
    )
    if (counts.pair >= LIMITS.codesPerEmailAndNetworkPerHour || counts.network >= LIMITS.codesPerNetworkPerHour || counts.day >= LIMITS.codesPerEmailPerDay) return null
    await q(`INSERT INTO login_codes (user_id, code_hash, ip_hash, expires_at) VALUES ($1, $2, $3, now() + interval '${CODE_MINUTES} minutes')`, [
      user.id,
      codeHash(email, code),
      network,
    ])
    return { email, code }
  })
}

/** Checks a code against the email's unexpired codes. Returns a new session token (for the cookie) or null. */
export async function verifyCode(rawEmail: string, rawCode: string): Promise<string | null> {
  const email = normalizeEmail(rawEmail)
  const code = rawCode.replace(/\D/g, '')
  if (!EMAIL.test(email) || code.length !== 6) return null
  return asServer(async (q) => {
    const [user] = await q<{ id: string; wrong: number }>(
      `SELECT u.id, COALESCE((SELECT sum(attempts) FROM login_codes WHERE user_id = u.id AND created_at > now() - interval '1 day'), 0)::int AS wrong
       FROM users u WHERE u.email = $1`,
      [email],
    )
    if (!user || user.wrong >= LIMITS.wrongGuessesPerEmailPerDay) return null
    const active = await q<{ id: string; code_hash: string }>(
      `SELECT id, code_hash FROM login_codes WHERE user_id = $1 AND used_at IS NULL AND expires_at > now() AND attempts < $2
       ORDER BY created_at DESC FOR UPDATE`,
      [user.id, LIMITS.attemptsPerCode],
    )
    if (!active.length) return null
    const match = active.find((row) => sameHash(row.code_hash, codeHash(email, code)))
    if (!match) {
      // One wrong guess counts against the newest code.
      await q('UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1', [active[0].id])
      return null
    }
    await q('UPDATE login_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [user.id])
    const token = randomBytes(32).toString('base64url')
    await q(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`, [sha256(token), user.id])
    return token
  })
}

/** The signed-in user for a session token, or null. */
export async function userForSession(token: string | undefined): Promise<{ id: string; email: string } | null> {
  if (!token || token.length > 100) return null
  const [user] = await asServer((q) =>
    q<{ id: string; email: string }>('SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()', [sha256(token)]),
  )
  return user ?? null
}

export async function endSession(token: string | undefined) {
  if (token) await asServer((q) => q('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]))
}

/** Makes a new Shortcut key for the user, replacing any old one. The key is shown once and never stored. */
export async function newShortcutKey(userId: string): Promise<string> {
  const key = `shk_${randomBytes(24).toString('base64url')}`
  await asServer(async (q) => {
    await q('UPDATE shortcut_keys SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId])
    await q('INSERT INTO shortcut_keys (key_hash, user_id) VALUES ($1, $2)', [sha256(key), userId])
  })
  return key
}

export async function revokeShortcutKeys(userId: string) {
  await asServer((q) => q('UPDATE shortcut_keys SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]))
}

export async function hasShortcutKey(userId: string): Promise<boolean> {
  const [row] = await asServer((q) => q('SELECT 1 FROM shortcut_keys WHERE user_id = $1 AND revoked_at IS NULL', [userId]))
  return Boolean(row)
}

export async function userForShortcutKey(key: string | undefined): Promise<string | null> {
  if (!key || !key.startsWith('shk_') || key.length > 80) return null
  const [row] = await asServer((q) => q<{ user_id: string }>('SELECT user_id FROM shortcut_keys WHERE key_hash = $1 AND revoked_at IS NULL', [sha256(key)]))
  return row?.user_id ?? null
}

/** Adds someone to the invite list (used by `npm run invite`). */
export async function invite(rawEmail: string, name?: string) {
  const email = normalizeEmail(rawEmail)
  if (!EMAIL.test(email)) throw new Error(`"${rawEmail}" isn't an email address`)
  await asServer((q) => q('INSERT INTO users (email, name) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING', [email, name ?? null]))
}

/** Deletes a person and everything they saved (items, price history, sessions, codes and keys all cascade). */
export async function deleteAccount(userId: string) {
  await asServer((q) => q('DELETE FROM users WHERE id = $1', [userId]))
}
