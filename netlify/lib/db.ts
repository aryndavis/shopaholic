// Database access. Two doors, on purpose:
// - asUser(): every wishlist read or write. Runs in a transaction as the `shopper` role with `app.user_id` set, so
//   Postgres Row Level Security limits it to that user's rows, even if a query forgets a WHERE clause.
// - asServer(): sign-in only (users, codes, sessions, shortcut keys). Those tables are never granted to `shopper`.
import pg from 'pg'

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>

let pool: pg.Pool | undefined

/**
 * Tests point this at a local database; in production it reads NETLIFY_DB_URL. The local emulator is a single
 * Postgres session shared by every connection, so tests use one connection at a time (`max: 1`).
 */
export function setConnectionString(url: string, max = 3) {
  void pool?.end()
  pool = new pg.Pool({ connectionString: url, max })
}

function getPool(): pg.Pool {
  if (!pool) {
    const url = process.env.NETLIFY_DB_URL
    if (!url) throw new Error('NETLIFY_DB_URL is not set')
    setConnectionString(url)
  }
  return pool!
}

async function inTransaction<T>(setup: (client: pg.PoolClient) => Promise<void>, fn: (q: Query) => Promise<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    await setup(client)
    const q: Query = async (text, params) => (await client.query(text, params as unknown[])).rows
    const result = await fn(q)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Runs `fn` as the given user. Row Level Security keeps it to that user's own wishlist. */
export function asUser<T>(userId: string, fn: (q: Query) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) throw new Error('bad user id')
  return inTransaction(async (client) => {
    await client.query('SET LOCAL ROLE shopper')
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId])
  }, fn)
}

/** Runs `fn` as the server, for sign-in tables only. */
export function asServer<T>(fn: (q: Query) => Promise<T>): Promise<T> {
  return inTransaction(async () => {}, fn)
}

/**
 * Confirms the app can read wishlists as the limited `shopper` role. If the database account Netlify connects with
 * isn't allowed to switch to it, this fails, and the fix is `GRANT shopper TO <that account>`.
 */
export async function checkDatabase(): Promise<void> {
  await asUser('00000000-0000-0000-0000-000000000000', (q) => q('SELECT count(*) FROM items'))
}

export async function closeDb() {
  await pool?.end()
  pool = undefined
}
