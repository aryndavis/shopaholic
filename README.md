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
- **Privacy:** each person's wishlist is separated by the database itself. Every wishlist query runs as a limited
  Postgres role with Row Level Security, so one person can't see another's items even if a query forgets to filter.
  `tests/separation.test.ts` proves it.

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
3. Invite people: `NETLIFY_DB_URL=… npm run invite -- friend@example.com "Their name"`.

## What's next

See [ROADMAP.md](ROADMAP.md): "This or that?" ranking, the cool-off rule, gift lists with reminders, a 2-week digest,
and later, saved measurements with size recommendations.
