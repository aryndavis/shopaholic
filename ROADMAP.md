# Shopaholic roadmap

## Version 1 (this release)

- Invite-only sign-in with an emailed 6-digit code
- Each person's wishlist kept separate by the database itself (Row Level Security), with tests that prove it
- Save a link (tracking codes stripped) with a name, price, photo, want level (1–5), note, and "for me" or "gift for …"
- Wishlist with All / For me / Gifts / On sale / Bought; chips for price drops, your target price, and sold out
- Item page: want level, note, target price, gift details, "I bought it", remove, and editing the name, price, store
  and photo by hand
- Prices in other currencies keep the store's price and show an approximate dollar price at today's rate
- Download your data, or delete your account and everything in it
- Works on desktop too: more items per row and a side-by-side item page
- A Safari Share-menu Shortcut that saves the page you're on, including its price; sharing it again records a price check
- Installable on the iPhone Home Screen
- The design: a sunset sky with liquid-gold frames, wandering lava and a small orbiting solar system

### Why prices come from Safari (Phase 0, Dec 1, 2026)

Seven real product links were tested. Only one store (Posteritati) let a server read its page; Tyler McGillivary,
Babes, KidSuper, Etsy, Lacoste and eBay all refused (bot protection). So prices are read from the page you already have
open in Safari, through the Shortcut, never by scraping from a server.

## Next

- **"This or that?" ranking:** tap the one you want more; the want level becomes the starting score.
- **Cool-off rule:** new items for yourself wait 14 days before showing as "ready to buy" (not for gifts). Tell me
  afterward if something was on sale while it cooled off.
- **Gift lists:** people with likes, dislikes and sizes; birthdays and holidays (yearly, Feb 29, holidays that move);
  reminders a few weeks before; gift history so nothing repeats. Gift alerts stay vague on the lock screen.
- **The 2-week digest:** top items, current sales and upcoming gift dates, at most one notification a day.
- **eBay and Etsy APIs:** their official APIs can check prices and whether a listing has ended, without scraping.
- **Photo uploads:** add a screenshot from your camera roll when a store's photo can't be read.
- **Your own currency:** a per-person home currency for friends outside the US.
- **Search and sorting** once lists get long, and spotting the same product saved from two different links.

## Later: measurements and size recommendations

Not in version 1. The plan:

- **Saved measurements (optional).** Each person can store their own measurements (chest/bust, waist, hips,
  inseam, foot length, ring size, and so on) and preferred fit (snug, regular, relaxed). Off by default, private to
  that person like everything else, and easy to delete. Gift profiles could hold sizes for other people the same way.
- **Size charts.** When an item is saved, read the store's size chart if the page has one (often a table on the
  product page or a linked "size guide"). Since stores block servers, this would also come through the Safari
  Shortcut, reading the chart from the open page. Charts are saved per store and category (tops, bottoms, shoes) so they
  can be reused, and can be entered by hand when they can't be read.
- **Recommendations.** Compare the measurements with the chart to suggest a size, with a plain explanation ("Your
  waist is 28 in; their M is 27–29 in"). When someone sits between sizes, use their fit preference, and say when it's a
  close call. Never present a guess as certain.
- **Learning from what fits.** After marking something "bought", optionally note how it fit (small, right, big), to
  adjust future suggestions for that store.
- **Privacy.** Measurements are sensitive. They'd get their own table under the same owner-only rules, be left out of
  any export unless asked for, and never be sent to stores.
