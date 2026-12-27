// npm run dev: the whole shop on your own computer. With no key in .env it uses a pretend Stripe.
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { existsSync, readFileSync } from 'node:fs'; import { execSync } from 'node:child_process'; import path from 'node:path';
import * as shop from './lib/shop.js'; import { fakeStripe } from './test/fake-stripe.mjs';
execSync('node build.mjs', { stdio: 'inherit' });
const env = {}; if (existsSync('.env')) for (const l of readFileSync('.env', 'utf8').split('\n')) { const m = l.match(/^(\w+)=(.+)$/); if (m) env[m[1]] = m[2].trim(); }
const port = +process.env.PORT || 4321, home = `http://localhost:${port}`; let fake;
if (!env.STRIPE_SECRET_KEY) { fake = await fakeStripe(home + '/pretend-pay?s='); Object.assign(env, { STRIPE_SECRET_KEY: 'pretend', STRIPE_API: fake.url }); }
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml' };
http.createServer(async (req, res) => {
  const u = new URL(req.url, home), send = (s, b, t = 'text/html') => { res.writeHead(s, { 'content-type': t }); res.end(b); };
  const api = u.pathname.match(/^\/api\/(stock|checkout|cancel|webhook)$/);
  if (api) { let b = ''; for await (const c of req) b += c; const r = await shop[api[1]](new Request(u, { method: req.method, headers: req.headers, body: req.method === 'POST' ? b : undefined }), env); res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text()); }
  if (fake && u.pathname === '/pretend-pay') {
    const s = fake.sessions.get(u.searchParams.get('s')); if (!s) return send(404, 'No such payment page');
    if (u.searchParams.has('ok')) { s.status = 'complete'; for (const id of s.metadata.pieces.split(',')) { const p = fake.products.get('piece_' + id); delete p.metadata['hold_' + s.metadata.token]; p.metadata['paid_' + s.metadata.token] = 'pretend'; } res.writeHead(303, { location: s.success_url }); return res.end(); }
    return send(200, `<body style="font:18px sans-serif;max-width:30em;margin:15vh auto"><h1>Pretend payment page</h1><p>On the real site this is Stripe.</p><p><a href="?s=${s.id}&ok=1" id="ok">Pay</a> &nbsp; <a href="${s.cancel_url}" id="no">Go back</a></p>`);
  }
  let f = path.join('dist', path.normalize(decodeURIComponent(u.pathname)).replace(/^(\.\.[/\\])+/, ''), u.pathname.endsWith('/') ? 'index.html' : '');
  if (!path.extname(f) && existsSync(f + '.html')) f += '.html';
  try { send(200, await readFile(f), type[path.extname(f)] || 'application/octet-stream'); } catch { send(404, await readFile('dist/404.html')); }
}).listen(port, () => console.log(`Open ${home}${fake ? '   (pretend payments)' : ''}`));
