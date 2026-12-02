// Starts a throwaway Postgres (Netlify's local database emulator) with the real migrations applied.
import { NetlifyDB } from '@netlify/database-dev'
import { fileURLToPath } from 'node:url'
import { closeDb, setConnectionString } from '../netlify/lib/db.ts'

const migrations = fileURLToPath(new URL('../netlify/database/migrations', import.meta.url))

export async function startDb() {
  const db = new NetlifyDB({ logger: () => {} })
  const url = await db.start()
  await db.applyMigrations(migrations)
  setConnectionString(url, 1)
  return {
    db,
    async stop() {
      await closeDb()
      await db.stop()
    },
  }
}
