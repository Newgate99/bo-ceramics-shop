// A tiny stand-in for the parts of Stripe the shop uses, for tests and `npm run dev`.
import http from 'node:http';
export async function fakeStripe(pay = null) {
  const products = new Map(), sessions = new Map(); let n = 0;
  const nest = q => { const o = {}; for (const [k, v] of new URLSearchParams(q)) { const path = k.replace(/\]/g, '').split('['); let c = o; path.forEach((x, i) => { if (i === path.length - 1) c[x] = v; else c = c[x] ??= {}; }); } return o; };
  const api = { products, sessions, jitter: 0, failSessions: false, reset() { products.clear(); sessions.clear(); } };
  const srv = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const wait = () => new Promise(r => setTimeout(r, Math.random() * api.jitter)); await wait();
    const u = new URL(req.url, 'http://x'), p = u.pathname.replace('/v1/', '').split('/'), body = nest(b);
    const send = async (d, s = 200) => { const t = JSON.stringify(d); await wait(); res.writeHead(s, { 'content-type': 'application/json' }); res.end(t); }, err = (s, m) => send({ error: { message: m } }, s);
    if (p[0] === 'products') {
      if (req.method === 'GET' && !p[1]) return send({ data: u.searchParams.getAll('ids[]').filter(i => products.has(i)).map(i => products.get(i)) });
      if (req.method === 'GET') return products.has(p[1]) ? send(products.get(p[1])) : err(404, 'No such product');
      if (!p[1]) { if (products.has(body.id)) return err(400, 'exists'); products.set(body.id, { ...body, metadata: {} }); return send(products.get(body.id)); }
      const x = products.get(p[1]); if (!x) return err(404, 'none'); for (const [k, v] of Object.entries(body.metadata || {})) v === '' ? delete x.metadata[k] : x.metadata[k] = v; return send(x);
    }
    if (p[0] === 'checkout') {
      if (p[3] === 'expire') { const s = sessions.get(p[2]); if (s?.status !== 'open') return err(400, 'not open'); s.status = 'expired'; return send(s); }
      if (api.failSessions) return err(500, 'down'); const id = 'cs_test_' + ++n; const s = { ...body, id, status: 'open', url: pay ? pay + id : 'https://checkout.stripe.test/' + id }; sessions.set(id, s); return send(s);
    }
    err(404, 'unknown');
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); api.url = `http://127.0.0.1:${srv.address().port}`; api.close = () => srv.close(); return api;
}
