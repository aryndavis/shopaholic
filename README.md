# Shopaholic

An invite-only wishlist for the things you find while shopping online. Save a link from Safari, rate how much you
want it, note the size or color, mark gift ideas for people, and see when the price drops.

![Wishlist](docs/screenshots/wishlist.png) ![An item](docs/screenshots/item.png) ![Signing in](docs/screenshots/login.png)

![Wishlist on a desktop](docs/screenshots/desktop-wishlist.png)

## How it works

- **Saving:** paste a link with **+**, or share any store page from Safari with the **Save to Shopaholic** Shortcut
  (setup steps are in the app under **Me**). Tracking codes are stripped from links, and saving the same link again
  records a price check instead of making a duplicate.
- **Prices:** read from the page you have open in Safari. Most big stores block servers from reading their pages
  (see [ROADMAP.md](ROADMAP.md)), so the app never scrapes.
- **Sign-in:** invite-only. Enter your email and type the 6-digit code that arrives. Only hashes of codes, sessions
  and Shortcut keys are stored.
- **Deals:** a card says **−15%** when the price drops below the highest seen, **Your price** when it reaches the
  target you set, and **Sold out** when the store says so. **On sale** lists them; **Bought** keeps what you bought.
- **Other currencies:** an item keeps the store's real price (say €40) and shows about what it is in dollars (≈ $43),
  using free daily rates from open.er-api.com. A bare "$" means US dollars; symbols several currencies share ("kr", "¥")
  and anything else unclear are shown as unknown, never guessed.
- **Your data:** download everything as a file, or delete your account and all of it, from **Me**.
- **Privacy:** each person's wishlist is separated by the database itself. Every wishlist query runs as a limited
  Postgres role with Row Level Security, so one person can't see another's items even if a query forgets to filter.
  `tests/separation.test.ts` proves it.

## How the code is laid out

| Where | What it does |
| --- | --- |
| `netlify/database/migrations/` | The tables and the Row Level Security rules |
| `netlify/lib/db.ts` | The two ways into the database: `asUser` (wishlists, limited role) and `asServer` (sign-in only) |
| `netlify/lib/auth.ts` | Codes, sessions, Shortcut keys, invites, deleting an account |
| `netlify/lib/items.ts` | Saving, listing, editing and removing items |
| `netlify/lib/validate.ts` | Checking every value people send, with plain-language errors |
| `netlify/lib/links.ts` | Cleaning links and reading product details from a page |
| `netlify/lib/currency.ts` | Reading currencies stores write (codes and symbols) and converting to dollars with daily rates |
| `netlify/lib/safe-fetch.ts`, `images.ts` | Fetching only public addresses; keeping only real images |
| `netlify/lib/api.ts` | The `/api` routes, grouped by who may call them |
| `netlify/functions/api.ts` | Plugs Netlify's email, storage and request info into the API |
| `src/screens/` | One file per screen; `Shell.tsx` is the frame they share |
| `src/Scene.tsx`, `src/Portal.tsx` | The animated sky, and an item in its gold frame |

## Stack

React + Vite, Netlify Functions, Netlify Database (Postgres), Netlify Blobs (saved product photos), Resend (sign-in
emails).

## Running it

```sh
npm install
npm test            # the database tests start their own throwaway Postgres
npm run build
npm run demo        # http://localhost:8888, sign in as demo@example.com (the code prints in the terminal)
```

`npm run dev` runs it through the Netlify CLI with a local database instead.

## Setting it up on Netlify

1. Create the site from this repo. Netlify Database is created on the first deploy and the migrations in
   `netlify/database/migrations` run before each deploy goes live.
2. Environment variables: `RESEND_API_KEY`, and `EMAIL_FROM` (for example `Shopaholic <login@shopaholic.arynlynn.com>`).
   Optional: `VITE_SHORTCUT_URL`, an iCloud link to a shared copy of the Shortcut that asks for the key on first run.
3. After the first deploy, open `/api/health`. It confirms wishlists are read through the limited database role. If it
   fails with "permission denied to set role", run `GRANT shopper TO <the database account Netlify uses>;` once.
4. Invite people: `NETLIFY_DB_URL=… npm run invite -- friend@example.com "Their name"`.

## What's next

See [ROADMAP.md](ROADMAP.md): "This or that?" ranking, the cool-off rule, gift lists with reminders, a 2-week digest,
and later, saved measurements with size recommendations.
