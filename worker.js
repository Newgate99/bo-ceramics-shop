// Runs on Cloudflare in front of the finished pages. It only handles /api/stock and /api/order.
// ORDERS_URL is the Google Apps Script web address, kept as a secret in Cloudflare (never in this repo).
import pieces from './content/pieces.json' with { type: 'json' };
import shop from './content/shop.json' with { type: 'json' };

const byId = new Map(pieces.map(p => [p.id, p])), MAX_ITEMS = 12, FRESH = 15e3;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
let kept = null;                                             // last answer from the Sheet

async function sheet(env, body) {
  const r = await fetch(env.ORDERS_URL, { ...(body ? { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) } : {}), redirect: 'follow', signal: AbortSignal.timeout(25e3) });
  const data = await r.json();                               // Google sends a web page, not JSON, when something is wrong
  if (!data.ok && !data.error) throw new Error('unexpected answer');
  return data;
}

export async function stock(env, now = Date.now()) {
  if (!env.ORDERS_URL) return json({ ready: false });
  if (kept && now - kept.at < FRESH) return json(kept.body);
  try {
    const { left, price = {} } = await sheet(env), out = {}, cost = {};   // prices follow the Sheet; a blank one keeps the price in pieces.json
    for (const p of pieces) {
      if (price[p.name] > 0) cost[p.id] = price[p.name];
      if (typeof left[p.name] === 'number') out[p.id] = cost[p.id] || p.price ? left[p.name] : 0;
    }
    kept = { at: now, body: { ready: true, left: out, price: cost } };
    return json(kept.body);
  } catch (e) { console.error('stock', e.message); return json(kept ? kept.body : { ready: false }); }
}

const line = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const post = v => { const m = line(v, 20).toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/); return m ? m[1] + ' ' + m[2] : ''; };   // n11aa becomes N1 1AA

export async function order(request, env) {
  const from = request.headers.get('origin');
  if (from && from !== new URL(request.url).origin) return json({ error: 'bad_request' }, 403);
  let b; try { const t = await request.text(); if (t.length > 8000) throw 0; b = JSON.parse(t); } catch { return json({ error: 'bad_request' }, 400); }
  if (b?.website) return json({ ok: true });                 // a hidden box only robots fill in
  const ids = b?.pieces, name = line(b?.name, 100), email = line(b?.email, 200), street = line(b?.street, 150), city = line(b?.city, 80), postcode = post(b?.postcode), phone = line(b?.phone, 40), ref = line(b?.ref, 40);
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_ITEMS || new Set(ids).size !== ids.length || !ids.every(i => typeof i === 'string' && byId.has(i))) return json({ error: 'bad_request' }, 400);
  const missing = [['name', name], ['email', /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)], ['street', street.length > 2], ['city', city.length > 1], ['country', b?.country === 'United Kingdom'], ['postcode', postcode], ['ref', /^[A-Za-z0-9-]{8,40}$/.test(ref)]].filter(x => !x[1]).map(x => x[0]);
  if (missing.length) return json({ error: 'missing', fields: missing }, 400);
  if (!env.ORDERS_URL) return json({ error: 'closed' }, 503);
  if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'x' })).success) return json({ error: 'slow_down' }, 429);
  const items = ids.map(i => byId.get(i)), delivery = Math.min(...shop.delivery.map(d => d.price));
  if (items.some(p => !p.price)) {                           // no saved price: only for sale once the Sheet has one
    const { price = {} } = await (await stock(env)).json();
    if (items.some(p => !p.price && !price[p.id])) return json({ error: 'bad_request' }, 400);
  }
  try {
    const r = await sheet(env, { ref, name, email, address: [street, city, b.country, postcode].join('\n'), phone, delivery, seen: typeof b.total === 'number' ? b.total : undefined, items: items.map(p => ({ name: p.name, price: p.price })), total: items.reduce((s, p) => s + p.price, delivery) });
    kept = null;
    if (r.error === 'sold') return json({ error: 'sold', pieces: items.filter(p => r.pieces.includes(p.name)).map(p => p.id) }, 409);
    if (r.error === 'price') return json({ error: 'price' }, 409);
    return r.ok ? json({ ok: true }) : json({ error: 'failed' }, 502);
  } catch (e) { console.error('order', e.message); return json({ error: 'failed' }, 502); }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/api/stock' && request.method === 'GET') return stock(env);
    if (path === '/api/order' && request.method === 'POST') return order(request, env);
    if (path.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    return env.ASSETS.fetch(request);
  }
};
