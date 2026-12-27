// Checkout, stock and Stripe webhooks. Plain web-standard code with no packages,
// so the same file runs on Cloudflare Pages, on Vercel and on your own computer.
//
// Stripe is the only database. Each piece is a Stripe product whose metadata holds:
//   hold_<token> = "<time placed>.<time it lapses>"   someone is at the payment page
//   paid_<token> = "<date>"                           someone has bought one
// Pieces left = made (from pieces.json) - paid - live holds.
import pieces from '../content/pieces.json' with { type: 'json' };
import shop from '../content/shop.json' with { type: 'json' };

const HOLD_MIN = 33, SESSION_MIN = 31, MAX_ITEMS = 12;
const byId = new Map(pieces.map(p => [p.id, p]));
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const pid = id => 'piece_' + id;

function flat(o, pre = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null) continue;
    const key = pre ? `${pre}[${k}]` : k;
    if (typeof v === 'object') flat(v, key, out); else out.append(key, String(v));
  }
  return out;
}
async function stripe(env, method, path, body) {
  const r = await fetch((env.STRIPE_API || 'https://api.stripe.com') + '/v1/' + path, {
    method, headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/x-www-form-urlencoded' }, body: body ? flat(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error?.message || 'Stripe error ' + r.status), { status: r.status, code: data.error?.code });
  return data;
}
const holds = (product, now) => Object.entries(product.metadata || {}).filter(([k]) => k.startsWith('hold_'))
  .map(([k, v]) => { const [placed, lapses] = v.split('.').map(Number); return { key: k, placed, lapses }; }).filter(h => h.lapses > now)
  .sort((a, b) => a.placed - b.placed || (a.key < b.key ? -1 : 1));
const paid = product => Object.keys(product.metadata || {}).filter(k => k.startsWith('paid_')).length;
const left = (piece, product, now) => piece.made === null ? null : Math.max(0, piece.made - (product ? paid(product) + holds(product, now).length : 0));

async function product(env, piece) {
  try { return await stripe(env, 'GET', 'products/' + pid(piece.id)); }
  catch (e) { if (e.status !== 404) throw e; }
  try { return await stripe(env, 'POST', 'products', { id: pid(piece.id), name: piece.name, description: `${piece.glaze}. ${piece.size}.${piece.number ? ` Number ${piece.number}.` : ''}` }); }
  catch (e) { return stripe(env, 'GET', 'products/' + pid(piece.id)); }   // someone else created it first
}
const release = (env, ids, token) => Promise.all(ids.map(id => stripe(env, 'POST', 'products/' + pid(id), { metadata: { ['hold_' + token]: '' } })));

export async function stock(request, env) {
  if (!env.STRIPE_SECRET_KEY) return json({ open: false, left: {} });
  const now = Date.now(), out = {};
  const limited = pieces.filter(p => p.made !== null);
  for (let i = 0; i < limited.length; i += 100) {
    const part = limited.slice(i, i + 100), q = part.map(p => 'ids[]=' + pid(p.id)).join('&');
    const found = new Map((await stripe(env, 'GET', `products?limit=100&${q}`)).data.map(p => [p.id, p]));
    for (const p of part) out[p.id] = left(p, found.get(pid(p.id)), now);
  }
  return json({ open: true, left: out }, 200, { 'cache-control': 'public, max-age=0, s-maxage=5' });
}

export async function checkout(request, env) {
  if (!env.STRIPE_SECRET_KEY) return json({ error: 'closed' }, 503);
  let ids;
  try { ids = (await request.json()).pieces; } catch { return json({ error: 'bad_request' }, 400); }
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_ITEMS || new Set(ids).size !== ids.length || !ids.every(i => typeof i === 'string' && byId.has(i))) return json({ error: 'bad_request' }, 400);
  const items = ids.map(i => byId.get(i)), limited = items.filter(p => p.made !== null);
  const token = crypto.randomUUID().replaceAll('-', '').slice(0, 20);
  const held = limited.map(p => p.id);
  try {
    // Place a hold on every piece, then read back. If a piece has more holds than there are pieces, EVERYONE who
    // can see that lets go and tries again after a random pause. Whoever wrote last always sees the clash, so two
    // people can never both keep the same piece, however the requests are timed.
    let won = false;
    for (let go = 0; go < 6 && !won; go++) {
      if (go) await new Promise(r => setTimeout(r, Math.random() * (env.RETRY_MS || 120) * 1.7 ** go));
      const now = Date.now(), products = await Promise.all(items.map(p => product(env, p)));
      const gone = items.filter((p, i) => left(p, products[i], now) === 0).map(p => p.id);
      if (gone.length) {
        const settled = items.filter((p, i) => p.made !== null && (p.made <= paid(products[i]) || holds(products[i], now).some(h => now - h.placed > 1500))).map(p => p.id).filter(i => gone.includes(i));
        if (settled.length) return json({ error: 'sold', pieces: settled }, 409);
        continue;                                       // someone is mid-click: see how it settles
      }
      const fits = await Promise.all(limited.map(async p => {
        const old = products[items.indexOf(p)], live = new Set(holds(old, now).map(h => h.key));
        const lapsed = Object.keys(old.metadata || {}).filter(k => k.startsWith('hold_') && !live.has(k));
        await stripe(env, 'POST', 'products/' + pid(p.id), { metadata: { ...Object.fromEntries(lapsed.map(k => [k, ''])), ['hold_' + token]: `${now}.${now + HOLD_MIN * 60e3}` } });
        const after = await stripe(env, 'GET', 'products/' + pid(p.id));
        return paid(after) + holds(after, Date.now()).length <= p.made;
      }));
      won = fits.every(Boolean);
      if (!won) await release(env, held, token);
    }
    if (!won) return json({ error: 'busy' }, 409);

    const site = (env.SITE_URL || new URL(request.url).origin).replace(/\/$/, '');
    const session = await stripe(env, 'POST', 'checkout/sessions', {
      mode: 'payment', payment_method_types: { 0: 'card' }, expires_at: Math.floor(Date.now() / 1000) + SESSION_MIN * 60,
      success_url: site + '/thanks', cancel_url: site + '/?basket=open#all',
      line_items: Object.fromEntries(items.map((p, i) => [i, { quantity: 1, price_data: { currency: shop.currency, unit_amount: Math.round(p.price * 100), product: pid(p.id) } }])),
      shipping_address_collection: { allowed_countries: Object.fromEntries([...new Set(shop.delivery.flatMap(d => d.countries))].map((c, i) => [i, c])) },
      shipping_options: Object.fromEntries(shop.delivery.map((d, i) => [i, { shipping_rate_data: { type: 'fixed_amount', display_name: d.label, fixed_amount: { amount: Math.round(d.price * 100), currency: shop.currency },
        delivery_estimate: { minimum: { unit: 'business_day', value: d.minDays }, maximum: { unit: 'business_day', value: d.maxDays } } } }])),
      metadata: { token, pieces: ids.join(',') },
    });
    return json({ url: session.url, session: session.id });
  } catch (e) {
    await release(env, held, token).catch(() => {});
    console.error('checkout', e.message);
    return json({ error: 'stripe' }, 502);
  }
}

// Shopper came back without paying: close their payment page first, then free the pieces.
export async function cancel(request, env) {
  if (!env.STRIPE_SECRET_KEY) return json({ ok: true });
  let id; try { id = (await request.json()).session; } catch {}
  if (typeof id !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(id)) return json({ error: 'bad_request' }, 400);
  try { await freed(env, await stripe(env, 'POST', `checkout/sessions/${id}/expire`)); } catch { return json({ ok: false }); }   // already paid or already closed
  return json({ ok: true });
}
const limitedIds = s => (s.metadata?.pieces || '').split(',').filter(i => byId.has(i) && byId.get(i).made !== null);
const freed = (env, s) => s.metadata?.token ? release(env, limitedIds(s), s.metadata.token) : null;

async function signed(body, header, secret) {
  const parts = (header || '').split(',').map(x => x.split('=')), t = parts.find(x => x[0] === 't')?.[1], sigs = parts.filter(x => x[0] === 'v1').map(x => x[1]);
  if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(t + '.' + body)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return sigs.some(s => { if (s.length !== want.length) return false; let d = 0; for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ want.charCodeAt(i); return d === 0; });
}
export async function webhook(request, env) {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) return json({ error: 'closed' }, 503);
  const body = await request.text();
  if (!await signed(body, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET)) return json({ error: 'bad_signature' }, 400);
  const event = JSON.parse(body), s = event.data.object;
  if (event.type === 'checkout.session.completed' && s.metadata?.token)   // safe to receive twice
    await Promise.all(limitedIds(s).map(id => stripe(env, 'POST', 'products/' + pid(id), { metadata: { ['hold_' + s.metadata.token]: '', ['paid_' + s.metadata.token]: new Date().toISOString().slice(0, 10) } })));
  if (event.type === 'checkout.session.expired') await freed(env, s);
  return json({ received: true });
}
