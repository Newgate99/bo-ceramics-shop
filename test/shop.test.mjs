import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict'; import { createHmac } from 'node:crypto';
import { fakeStripe } from './fake-stripe.mjs'; import * as shop from '../lib/shop.js'; import pieces from '../content/pieces.json' with { type: 'json' };
const S = await fakeStripe(), env = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_API: S.url, RETRY_MS: 40 };
const A = pieces.filter(p => p.made === 1).map(p => p.id), none = pieces.find(p => p.made === 0)?.id;
const post = (b, h = {}) => new Request('https://shop.test/api/x', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b), headers: h });
const buy = async ids => { const r = await shop.checkout(post({ pieces: ids }), env); return { status: r.status, ...(await r.json()) }; };
const left = async () => (await (await shop.stock(new Request('https://shop.test/api/stock'), env)).json()).left;
const hook = (type, session, secret = 'whsec_x', age = 0) => { const b = JSON.stringify({ type, data: { object: session } }), t = Math.floor(Date.now() / 1000) - age; return shop.webhook(post(b, { 'stripe-signature': `t=${t},v1=${createHmac('sha256', secret).update(t + '.' + b).digest('hex')}` }), env); };
beforeEach(() => S.reset()); test.after(() => S.close());
test('charges the price in pieces.json plus delivery', async () => { const r = await buy([A[0], A[1]]); assert.equal(r.status, 200); const s = S.sessions.get(r.session); assert.equal(s.line_items[0].price_data.unit_amount, String(pieces.find(p => p.id === A[0]).price * 100)); assert.ok(s.shipping_options[0]); assert.ok(s.expires_at > Date.now() / 1000 + 1800); });
test('refuses nonsense baskets', async () => { for (const b of [[], ['nope'], [A[0], A[0]], 'x', null, Array(13).fill('a')]) assert.equal((await buy(b)).status, 400); assert.equal((await shop.checkout(post('{'), env)).status, 400); });
test('refuses a sold piece', async () => { if (none) assert.deepEqual((await buy([none])).pieces, [none]); });
test('a piece is held while someone pays, and returns if they cancel', async () => { const r = await buy([A[0]]); assert.equal((await left())[A[0]], 0); assert.equal((await buy([A[0]])).status, 409); await shop.cancel(post({ session: r.session }), env); assert.equal((await left())[A[0]], 1); assert.equal((await buy([A[0]])).status, 200); });
test('payment marks it sold for good, even if Stripe tells us twice', async () => { const r = await buy([A[0]]); const s = S.sessions.get(r.session); s.status = 'complete'; for (let i = 0; i < 2; i++) assert.equal((await hook('checkout.session.completed', s)).status, 200); assert.equal((await left())[A[0]], 0); await shop.cancel(post({ session: r.session }), env); assert.equal((await left())[A[0]], 0); });
test('an expired payment page frees the piece', async () => { const r = await buy([A[0]]); await hook('checkout.session.expired', S.sessions.get(r.session)); assert.equal((await left())[A[0]], 1); });
test('a lapsed hold frees the piece even with no message from Stripe', async () => { await buy([A[0]]); const p = S.products.get('piece_' + A[0]); for (const k in p.metadata) p.metadata[k] = '1.2'; assert.equal((await left())[A[0]], 1); });
test('rejects forged or old webhook messages', async () => { const r = await buy([A[0]]), s = S.sessions.get(r.session); assert.equal((await hook('checkout.session.completed', s, 'wrong')).status, 400); assert.equal((await hook('checkout.session.completed', s, 'whsec_x', 900)).status, 400); });
test('ten people clicking at once: one-off is never sold twice', { timeout: 90000 }, async () => {
  let sold = 0;
  for (let n = 0; n < 45; n++) { S.reset(); S.jitter = [1, 4, 12][n % 3]; const r = await Promise.all(Array.from({ length: 10 }, () => buy([A[0]]))), won = r.filter(x => x.status === 200).length; assert.ok(won <= 1, 'sold twice'); sold += won; }
  S.jitter = 0; assert.ok(sold >= 36, `someone should nearly always get it, got ${sold}/45`); });
test('three of a kind: never more than three buyers', { timeout: 90000 }, async () => { const p = pieces.find(x => x.id === A[1]); p.made = 3; S.jitter = 5;
  for (let n = 0; n < 25; n++) { S.reset(); const r = await Promise.all(Array.from({ length: 8 }, () => buy([p.id]))); assert.ok(r.filter(x => x.status === 200).length <= 3); } S.jitter = 0; p.made = 1; });
test('overlapping baskets: no piece is ever in two', { timeout: 90000 }, async () => { S.jitter = 5;
  for (let n = 0; n < 25; n++) { S.reset(); const want = [[A[0], A[1]], [A[1], A[2]], [A[2], A[0]], [A[0]], [A[1]]], r = await Promise.all(want.map(buy)), got = want.filter((_, i) => r[i].status === 200).flat(); assert.equal(new Set(got).size, got.length); } S.jitter = 0; });
test('a failure at Stripe frees the pieces', async () => { S.failSessions = true; assert.equal((await buy([A[0]])).status, 502); S.failSessions = false; assert.equal((await left())[A[0]], 1); });
test('without a key the shop is closed, not broken', async () => { assert.equal((await shop.checkout(post({ pieces: [A[0]] }), {})).status, 503); assert.equal((await (await shop.stock(null, {})).json()).open, false); });
