# 柏 ceramics shop

Everything you'd change is in `content/`. You need [Node](https://nodejs.org) 22 or newer. There is nothing else to install.

    npm run dev      see the shop on your computer, with pretend payments if cards are on
    npm run check    list what is still missing before launch
    npm test         test checkout and stock

## Change what's for sale

Each line in `content/pieces.json` is one piece.

- `made`: how many exist. `1` for a one-off, `0` for sold, `null` for made to order (never sells out). The most is 20.
- `room`: `shelf` or `table`.
- `photos`: file names from `public/photos/`, best one first. Square photos about 1200 pixels wide. A piece with a photo shows it in place of the computer image, everywhere except inside the room picture.
- `holds`: optional, such as "A flat white". Shown on the piece.
- `sample`: delete this once the line is true. While any piece is a sample, the site asks Google not to list it.

Never reuse an old `id` for a new piece: the payment system remembers it as sold.

Your name, address and delivery prices are in `content/shop.json`. The words on the other pages are in `content/pages/`. Yellow `<fill>` notes are questions only you can answer: replace each one, tags included.

## Use your real shelf and table

1. Take one photo straight on (shelf) and one from directly above (table), in daylight. Use a tripod or stack of books, 2000 pixels wide or more. Take a tall version of each for phones.
2. Open `tools/photo-studio.html` in Chrome or Edge. It works offline.
3. Click round each piece, then save. Unzip the file over this folder and replace the old files.

Only pieces you outline can be clicked in the picture. The rest are still for sale under View all.

## Orders by bank transfer

This is how the shop is set up now (`"payment": "transfer"` in `content/shop.json`). Nothing is paid on the site and there are no accounts, keys or fees.

1. Someone fills their basket and presses **Email your order**. An email to you opens with the pieces, the total and space for their address.
2. Reply to confirm, with your bank details. Never put bank details on the site.
3. **Mark the piece as sold straight away:** set its `made` to `0` in `content/pieces.json`. The site can't know a piece has gone until you do.

## Take card payments later

Set `"payment": "card"` in `content/shop.json`, and put back the fuller wording in `content/later/`. Then:


1. Open a Stripe account and stay in test mode. Copy the secret key that starts `sk_test_`.
2. Put the site online (below) and add the key as `STRIPE_SECRET_KEY`.
3. In Stripe, add a webhook to `https://YOUR-SITE/api/webhook` for `checkout.session.completed` and `checkout.session.expired`. Choose the **Snapshot** payload format, not Thin. Add its signing secret as `STRIPE_WEBHOOK_SECRET`, then deploy again. **Without this, a sold piece goes back on sale after about half an hour.**
4. Buy something with card `4242 4242 4242 4242`, any future date and any three digits. Check that the piece then shows as sold, that Stripe has the delivery address, and that the total is right.
5. Repeat 1 to 3 with the live keys. Turn on customer receipts in Stripe's email settings.

Someone paying has 31 minutes, and the piece is held for them. If you refund an order and want the piece back on sale, open that product in Stripe and delete its `paid_...` metadata line.

## Put it online

**Cloudflare Pages.** Put this folder in a private GitHub repository, then connect it. Build command `npm run build`, output folder `dist`. If you take cards, add the two Stripe values as secrets, for Production.

**Vercel.** Import the same repository. The settings are already in `vercel.json`. Vercel's free Hobby plan is for non-commercial sites, so a shop needs Pro.

Then set `url` in `content/shop.json` to your web address.

## How it fits together

`build.mjs` turns `content/` and `src/` into `dist/`. `lib/shop.js` is the card checkout (unused while payment is `transfer`), used by `functions/` (Cloudflare) and `api/` (Vercel). Stripe holds the stock records, so there is no database. `public/font-licences.txt` covers the fonts.

## Orders and the Google Sheet

`google/orders.gs` lives inside the "Ceramics catalogue" Google Sheet. The site (`worker.js`) asks it which pieces are still Available and sends it each order. It marks the pieces Sold, adds a row to the Orders tab and emails the order.

- The script's web address is stored in Cloudflare as a secret called `ORDERS_URL`. Never put it in this repo.
- Prices come from the `Price (£)` column. If one is blank, under £1, over £1,000 or not a number, the site uses `price` in `pieces.json`.
- To put a piece back on sale, change its Status in the Sheet to Available. The site follows within a minute.
- A piece's Name must be the same in the Sheet and in `content/pieces.json`.
- Until `ORDERS_URL` is set, the site falls back to `made` in `pieces.json`, and orders open in the shopper's own email.
