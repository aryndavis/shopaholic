// Adds someone to the invite list: `npm run invite -- friend@example.com "Friend's name"`.
// Run it with the database's connection string, e.g. `netlify env:get NETLIFY_DB_URL`, or inside `netlify dev`.
import { invite } from '../netlify/lib/auth.ts'
import { closeDb } from '../netlify/lib/db.ts'

const [email, name] = process.argv.slice(2)
if (!email) {
  console.error('Usage: npm run invite -- someone@example.com ["Their name"]')
  process.exit(1)
}
await invite(email, name)
await closeDb()
console.log(`Invited ${email}. They can sign in with an emailed code.`)
