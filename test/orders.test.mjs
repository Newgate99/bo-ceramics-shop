import test from 'node:test'; import assert from 'node:assert/strict';
import { book, serve } from './fake-sheet.mjs'; import { order, stock } from '../worker.js';
const good = { name: 'Ada Lin', email: 'ada@example.com', street: 'Flat 2, 1 High Street', city: 'London', country: 'United Kingdom', postcode: 'n11aa', phone: '+44 7700 900123', pieces: ['cow-mug'] };
let n = 0; const send = (env, over = {}, head = {}) => order(new Request('https://x.test/api/order', { method: 'POST', headers: { origin: 'https://x.test', ...head }, body: JSON.stringify({ ref: 'test-ref-' + ++n, ...good, ...over }) }), env).then(async r => [r.status, await r.json()]);
const setup = async t => { const b = book(), s = await serve(b); t.after(s.close); return [b, { ORDERS_URL: s.url }]; };
const status = (b, name) => b.tabs.Pieces.rows.find(r => r[2] === name)[3];

test('an order marks the piece sold, is written down and emailed', async t => {
  const [b, env] = await setup(t); assert.deepEqual(await send(env), [200, { ok: true }]);
  assert.equal(status(b, 'Cow print mug'), 'Sold'); const row = b.tabs.Orders.rows[1];
  assert.equal(row[3], 16.5); assert.equal(row[4], 'Ada Lin'); assert.equal(row[6], '+44 7700 900123');
  assert.equal(b.mail.length, 1); assert.equal(b.mail[0].to, 'h.bo.designstudios@gmail.com'); assert.equal(b.mail[0].replyTo, 'ada@example.com'); assert.match(b.mail[0].body, /Total, £16\.50/); assert.equal(row[7], 'Flat 2, 1 High Street\nLondon\nUnited Kingdom\nN1 1AA'); assert.ok(b.mail[0].body.includes(row[7]));
  const s = await (await stock(env, Date.now() + 1e6)).json(); assert.equal(s.ready, true); assert.equal(s.left['cow-mug'], 0); assert.equal(s.left['navy-band'], 1);
});
test('the same piece cannot sell twice, and nothing else in that basket is taken', async t => {
  const [b, env] = await setup(t); await send(env);
  assert.deepEqual(await send(env, { pieces: ['cow-mug', 'navy-band'] }), [409, { error: 'sold', pieces: ['cow-mug'] }]);
  assert.equal(status(b, 'Navy band mug'), 'Available'); assert.equal(b.mail.length, 1);
});
test('twenty people at once: one gets it', async t => {
  const [b, env] = await setup(t), r = await Promise.all(Array.from({ length: 20 }, () => send(env)));
  assert.equal(b.tabs.Orders.rows.length, 2); assert.equal(b.mail.length, 1);
});
test('sending the same order twice counts once', async t => { const [b, env] = await setup(t); await send(env, { ref: 'same-ref-1' }); assert.equal((await send(env, { ref: 'same-ref-1' }))[0], 200); assert.equal(b.mail.length, 1); });
test('phone is optional; everything else is needed, and the post code must be a UK one', async t => {
  const [, env] = await setup(t); assert.equal((await send(env, { phone: '' }))[0], 200);
  for (const [k, v] of [['name', ' '], ['email', 'nope'], ['street', 'x'], ['city', ''], ['country', 'France'], ['postcode', '12345']]) assert.deepEqual(await send(env, { pieces: ['navy-band'], [k]: v }), [400, { error: 'missing', fields: [k] }]);
});
test('prices come from the shop, unknown pieces and other websites are refused', async t => {
  const [b, env] = await setup(t); assert.equal((await send(env, { pieces: ['nope'] }))[0], 400); assert.equal((await send(env, {}, { origin: 'https://evil.test' }))[0], 403);
  assert.equal((await send(env, { total: 1, items: [{ name: 'x', price: 0 }] }))[0], 409); assert.equal(status(b, 'Cow print mug'), 'Available');
  await send(env, { items: [{ name: 'x', price: 0 }] }); assert.equal(b.tabs.Orders.rows[1][3], 16.5);
});
test('formulas typed into the form stay as text', async t => { const [b, env] = await setup(t); assert.equal((await send(env, { name: '=IMPORTXML("http://x")' }))[0], 200); assert.equal(b.tabs.Orders.rows[1][4][0], '='); });
test('robots are ignored, and email trouble does not lose the order', async t => {
  const [b, env] = await setup(t); await send(env, { website: 'spam' }); assert.equal(b.tabs.Orders, undefined);
  b.breakMail(true); assert.equal((await send(env))[0], 200); assert.match(b.tabs.Orders.rows[1][8], /failed/);
});
test('before Google is connected the shop says so, and nothing breaks', async () => { assert.deepEqual(await (await stock({})).json(), { ready: false }); assert.deepEqual(await send({}), [503, { error: 'closed' }]); });
const reprice = (b, name, v) => b.tabs.Pieces.rows.find(r => r[2] === name)[4] = v;
const live = async env => (await (await stock(env, Date.now() + 1e7 * ++n)).json()).price;
test('a price changed in the Sheet shows on the site, in the order and in the email', async t => {
  const [b, env] = await setup(t); reprice(b, 'Cow print mug', 18.5); assert.equal((await live(env))['cow-mug'], 18.5);
  assert.equal((await send(env, { total: 22 }))[0], 200); assert.equal(b.tabs.Orders.rows[1][3], 22); assert.match(b.mail[0].body, /Cow print mug, £18\.50/); assert.match(b.mail[0].body, /Total, £22\.00/);
});
test('someone shown an old price is asked again, and nothing is taken', async t => {
  const [b, env] = await setup(t); reprice(b, 'Cow print mug', 20);
  assert.deepEqual(await send(env, { total: 16.5 }), [409, { error: 'price' }]); assert.equal(status(b, 'Cow print mug'), 'Available'); assert.equal(b.mail.length, 0);
  assert.equal((await send(env, { total: 23.5 }))[0], 200);
});
test('blank or mistyped prices keep the saved price', async t => {
  const [b, env] = await setup(t);
  for (const v of ['', 'abc', 0, -5, 0.13, 13000]) { reprice(b, 'Cow print mug', v); assert.equal((await live(env))['cow-mug'], undefined); }
  assert.equal((await send(env, { total: 16.5 }))[0], 200); assert.equal(b.tabs.Orders.rows[1][3], 16.5);
  reprice(b, 'Navy band mug', '£1,0.50'); reprice(b, 'Navy band mug', '£15'); assert.equal((await live(env))['navy-band'], 15);
});
test('a piece with no price anywhere cannot be bought', async t => {
  const [b, env] = await setup(t), r = b.tabs.Pieces.rows.find(x => x[2] === 'Olive dip bowl'); r[3] = 'Available'; r[4] = '';
  assert.equal((await (await stock(env, Date.now() + 1e7 * ++n)).json()).left['olive-dip-bowl'], 0); assert.equal((await send(env, { pieces: ['olive-dip-bowl'] }))[0], 400); assert.equal(r[3], 'Available');
});
