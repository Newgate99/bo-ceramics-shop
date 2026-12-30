// Turns content/ into the finished site in dist/.   npm run build | npm run check | node build.mjs --preview
import { readFileSync as read, writeFileSync as write, mkdirSync, rmSync, cpSync, readdirSync, existsSync } from 'node:fs';
const preview = process.argv.includes('--preview'), J = f => JSON.parse(read(f, 'utf8'));
const shop = J('content/shop.json'), pieces = J('content/pieces.json'), out = 'dist', todo = [], stop = [];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const gbp = n => '£' + (n % 1 ? n.toFixed(2) : n), fill = t => { return `<mark class="fill">${t}</mark>`; };

// ---- catch mistakes before customers do
const seen = new Set();
for (const p of pieces) {
  const e = m => stop.push(`pieces.json, ${p.id || p.name}: ${m}`);
  if (!/^[a-z0-9-]+$/.test(p.id || '')) e('id must be lower-case letters, numbers and dashes'); if (seen.has(p.id)) e('id is used twice'); seen.add(p.id);
  if (['shelf', 'table', 'all', 'main'].includes(p.id)) e('that id is reserved');
  if (!(p.price > 0) && !(p.made === 0 && p.price === null)) e('price must be a number above 0 (a sold piece can have null)'); if (p.made !== null && !(Number.isInteger(p.made) && p.made >= 0 && p.made <= 20)) e('made must be a whole number from 0 to 20, or null for made to order');
  if (!['shelf', 'table'].includes(p.room)) e('room must be shelf or table');
  for (const k of ['name', 'size', 'glaze', 'kind', 'colour', 'pattern']) if (!p[k]) e(`${k} is missing`);
  for (const f of p.photos ||= []) if (!existsSync('public/photos/' + f)) e(`photo ${f} isn't in public/photos`);
}
const rooms = Object.fromEntries(['shelf', 'shelf-tall', 'table', 'table-tall'].map(k => [k, J(`content/rooms/${k}.json`)]));
if (stop.length) { console.error('\nFix these first:\n- ' + stop.join('\n- ') + '\n'); process.exit(1); }

if (!['transfer', 'card'].includes(shop.payment)) { console.error('\nshop.json: payment must be "transfer" or "card"\n'); process.exit(1); }
const samples = pieces.filter(p => p.sample).length;
if (samples) todo.push(`${samples} pieces are still samples. Correct each one in pieces.json, then delete its "sample": true`);
if (shop.sampleDelivery) todo.push('Delivery price and times are samples. Set them in shop.json, then delete "sampleDelivery"');
for (const [k, t] of [['url', 'Web address'], ['email', 'Email address'], ['legalName', 'Name you trade under'], ['address', 'Business address']]) if (!shop[k]) todo.push(`${t} is empty in shop.json ("${k}")`);
if (Object.values(rooms).some(r => r.render !== false)) todo.push('The shelf and table are still computer images. Replace them with tools/photo-studio.html');
if (pieces.some(p => !p.photos.length)) todo.push(`${pieces.filter(p => !p.photos.length).length} pieces have no real photo yet`);

// ---- shared bits
const deliveryline = 'UK delivery ' + gbp(Math.min(...shop.delivery.map(d => d.price))) + '. International delivery is subject to separate pricing.';
const legal = shop.legalName && shop.address ? `${esc(shop.legalName)}, ${esc(shop.address)}` : fill('Your trading name and address');
const vars = {
  shop: esc(shop.name), rendernote: shop.renderNote, weeks: shop.madeToOrderWeeks, deliveryline, legal,
  email: shop.email ? `<a href="mailto:${esc(shop.email)}">${esc(shop.email)}</a>` : fill('your email'),
  instagram: shop.instagram ? `I post new work on <a href="${esc(shop.instagram)}">Instagram</a>.` : '',
  returnpostage: shop.returnPostage === 'buyer' ? 'You pay the return postage.' : 'I pay the return postage.',
  deliverylist: '<ul>' + shop.delivery.map(d => `<li>${esc(d.label)}: ${gbp(d.price)}, usually ${d.minDays} to ${d.maxDays} working days</li>`).join('') + `</ul>${pieces.some(p => p.made === null) ? `<p>Made-to-order pieces take about ${shop.madeToOrderWeeks} weeks before they’re sent.</p>` : ''}`,
};
const put = (t, v) => t.replace(/\{\{(\w+)\}\}/g, (m, k) => v[k] ?? '');
const footer = up => `<footer><img src="${up}logo-light.webp" alt="${esc(shop.name)}"><nav aria-label="Information">${[['about', 'About'], ['delivery', 'Delivery and returns'], ['care', 'Care'], ['contact', 'Contact'], ['privacy', 'Privacy']].map(([f, t]) => `<a href="${up}${f}.html" data-page>${t}</a>`).join('')}</nav><p>${hide ? 'Preview.' : esc(shop.legalName || shop.name)}${rooms.shelf.render !== false ? ' Potted plant model by Khronos glTF Sample Assets, CC BY 4.0.' : ''}</p></footer>`;
const site = shop.url.replace(/\/$/, ''), hide = samples || !site;     // keep drafts out of Google
const clean = f => f.replace(/\.html$/, '');              // hosts serve /about for about.html
const head = (title, desc, path, image, extra = '') => preview ? '' : [`<meta name="description" content="${esc(desc)}">`, hide ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${site}/${clean(path)}">`,
  `<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website">`, site ? `<meta property="og:url" content="${site}/${clean(path)}"><meta property="og:image" content="${site}/${image}"><meta name="twitter:card" content="summary_large_image">` : '', extra].filter(Boolean).join('\n') + '\n';
const safe = o => JSON.stringify(o).replace(/</g, '\\u003c');

// ---- write
rmSync(out, { recursive: true, force: true }); mkdirSync(out + '/piece', { recursive: true }); cpSync('public', out, { recursive: true });
const spun = pieces.filter(p => existsSync(`public/img/spin-${p.id}.webp`)).map(p => p.id);
write(out + '/pieces.js', `// Made by build.mjs from content/. Edit those files, not this one.
const SHOP = ${safe({ preview, payment: shop.payment, email: shop.email, name: shop.name, delivery: shop.delivery[0].price })};
const PIECES = [\n${pieces.map(p => '  ' + safe({ id: p.id, name: p.name, price: p.price, made: p.made, size: p.size, holds: p.holds, no: p.number, stamp: p.stamp, glz: p.glaze, room: p.room, kind: p.kind, colour: p.colour, pattern: p.pattern, photos: p.photos, base: p.base !== false })).join(',\n')}\n];
const ROOMS = ${safe(rooms)};
const SPUN = ${safe(spun)};\n`);
const search = preview ? `<meta name="claude:search" content="Preview of a one-potter ceramics shop laid out as a home. Scroll a wooden mug shelf, look down on a sunlit lunch table, or browse everything in a filterable grid. Click a piece to spin it, turn it over to see the maker's seal, and add it to a basket. Also has about, delivery, care and privacy pages. Also called a pottery store or ceramics website mockup.">\n` : '';
write(out + '/index.html', put(read('src/index.html', 'utf8'), { ...vars, title: esc(shop.name), search, footer: footer(''), ownhide: preview ? 'hidden' : '', head: head(shop.name, shop.tagline, '', 'img/shelf.webp') }));
const page = (file, title, main, v = {}) => { const up = file.includes('/') ? '../' : ''; write(`${out}/${file}`, put(read('src/page.html', 'utf8'), { ...vars, title: `${esc(title)} | ${esc(shop.name)}`, up, main, footer: footer(up), head: head(title, v.desc || `${title}. ${shop.tagline}`, file, v.image || 'img/shelf.webp', v.extra) })); };
for (const f of readdirSync('content/pages')) {
  const t = read('content/pages/' + f, 'utf8'), title = t.match(/title: (.*?) -->/)[1];
  for (const m of t.matchAll(/<fill>(.*?)<\/fill>/g)) todo.push(`content/pages/${f}: ${m[1]}`);
  page(f, title, put(t.replace(/<!--.*?-->\n?/, '').replace(/<fill>(.*?)<\/fill>/g, (m, x) => fill(x)), vars));
}
if (shop.payment === 'card') page('thanks.html', 'Thank you', `<h1>Thank you</h1><p>Your order is in. Stripe will email your receipt, and I’ll pack your pieces.</p><p>${deliveryline ? 'Questions? Email ' + vars.email + '.' : ''}</p><p><a class="solid" href="index.html">Back to the shelf</a></p><script>try{localStorage.removeItem('bag');localStorage.removeItem('paying')}catch{}</script>`);
if (!preview) {
  page('404.html', 'Not found', '<h1>That shelf is empty</h1><p>The page you’re after has moved or never existed.</p><p><a class="solid" href="/index.html#all">See everything for sale</a></p>');
  write(out + '/404.html', read(out + '/404.html', 'utf8').replace(/(href|src)="(?!\/|http|mailto|#)/g, '$1="/'));
  for (const p of pieces) {
    const img = p.photos[0] ? 'photos/' + p.photos[0] : existsSync(`public/img/piece-${p.id}.jpg`) ? `img/piece-${p.id}.jpg` : 'img/shelf.webp', url = `${site}/piece/${p.id}`;
    const ld = site ? `<script type="application/ld+json">${safe({ '@context': 'https://schema.org', '@type': 'Product', name: p.name, image: `${site}/${img}`, description: `${p.glaze}. ${p.size}.`, sku: p.id, offers: p.price === null ? undefined : { '@type': 'Offer', url, price: p.price.toFixed(2), priceCurrency: shop.currency.toUpperCase(), availability: 'https://schema.org/' + (p.made === 0 ? 'SoldOut' : p.made === null ? 'MadeToOrder' : 'InStock') } })}</script>` : '';
    page(`piece/${p.id}.html`, p.name, `<div class="piece"><div><img src="../${img}" alt="${esc(p.name)}: ${esc(p.glaze)}" width="1200" height="1200">${p.photos.slice(1).map(f => `<img class="more" src="../photos/${f}" alt="${esc(p.name)}, another view" loading="lazy">`).join('')}</div><div><h1>${esc(p.name)}</h1><p class="price" id="pr">${p.made === 0 ? 'Sold' : gbp(p.price)}</p><dl><div><dt>Glaze</dt><dd>${esc(p.glaze)}</dd></div><div><dt>Size</dt><dd>${esc(p.size)}</dd></div>${p.holds ? `<div><dt>Holds</dt><dd>${esc(p.holds)}</dd></div>` : ''}${p.stamp ? `<div><dt>Has stamp?</dt><dd>${esc(p.stamp)}</dd></div>` : ''}${p.number ? `<div><dt>Number</dt><dd>${esc(p.number)}</dd></div>` : ''}</dl>${p.made === null ? `<p>Made to order, about ${shop.madeToOrderWeeks} weeks.</p>` : ''}<p><a class="solid" href="../index.html#${p.id}">${p.made === 0 ? 'See it' : 'Pick it up'} ${p.room === 'shelf' ? 'on the shelf' : 'on the table'}</a></p><p>${deliveryline} <a href="../delivery.html">Delivery and returns</a>. <a href="../care.html">How to look after it</a>.</p>${p.photos[0] ? '' : `<p>${shop.renderNote}</p>`}</div></div>`, { desc: `${p.glaze}. ${p.size}.`, image: img, extra: ld + (shop.payment === 'transfer' && p.made !== null ? `<script>fetch('../api/stock').then(r=>r.json()).then(r=>{if(!r.ready)return;const n=r.left['${p.id}'],c=r.price?.['${p.id}']??${p.price};if(typeof n==='number')addEventListener('DOMContentLoaded',f,{once:true}),document.readyState==='loading'||f();function f(){document.getElementById('pr').textContent=n<1?'Sold':'£'+(c%1?c.toFixed(2):c);const l=document.querySelector('script[type="application/ld+json"]');if(l&&c){const d=JSON.parse(l.textContent);if(d.offers){d.offers.price=c.toFixed(2);d.offers.availability='https://schema.org/'+(n<1?'SoldOut':'InStock');l.textContent=JSON.stringify(d)}}}}).catch(()=>{})</script>` : '') });
  }
  if (!hide) write(out + '/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', 'about.html', 'delivery.html', 'care.html', 'contact.html', ...pieces.map(p => `piece/${p.id}.html`)].map(u => `<url><loc>${site}/${clean(u)}</loc></url>`).join('\n')}\n</urlset>\n`);
  write(out + '/robots.txt', hide ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`);
}
console.log(`Built ${pieces.length} pieces into ${out}/`);
if (!preview) console.log(todo.length ? `\nBefore you launch:\n- ${todo.join('\n- ')}\n` : '\nReady to launch.\n');
if (process.argv.includes('--check') && todo.length) process.exit(1);
