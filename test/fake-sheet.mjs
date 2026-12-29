// Runs google/orders.gs for real, against a pretend spreadsheet and mailbox.
import vm from 'node:vm'; import http from 'node:http'; import { readFileSync } from 'node:fs';
const pieces = JSON.parse(readFileSync(new URL('../content/pieces.json', import.meta.url), 'utf8'));
export function book() {
  const tab = rows => {
    const s = { rows, getDataRange: () => ({ getValues: () => rows.map(r => [...r]) }), getLastRow: () => rows.length, setFrozenRows() {},
      getRange: (r, c, h = 1, w = 1) => { const o = { getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => rows[r - 1 + i]?.[c - 1 + j] ?? '')), setValue: v => o.setValues([[v]]), setFontWeight: () => o,
        setValues: v => { v.forEach((x, i) => { rows[r - 1 + i] ??= []; x.forEach((y, j) => { if (typeof y === 'string' && y[0] === '=') throw new Error('formula got in'); rows[r - 1 + i][c - 1 + j] = typeof y === 'string' ? y.replace(/^'/, '') : y; }); }); return o; } }; return o; } };
    return s; };
  const tabs = { Pieces: tab([['Photo', 'No.', 'Name', 'Status', 'Price (£)', 'Quantity'], ...pieces.map((p, i) => ['', i + 1, p.name, p.made === 0 ? 'Sold' : 'Available', 13, 1])]) }, mail = [];
  let mailBroken = false;
  const active = { getSheetByName: n => tabs[n] || null, insertSheet: n => tabs[n] = tab([]), getNumSheets: () => Object.keys(tabs).length };
  const box = { console: { error() {} }, SpreadsheetApp: { getActive: () => active, flush() {} }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    MailApp: { sendEmail: m => { if (mailBroken) throw new Error('quota'); mail.push(m); } }, ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ setMimeType: () => t }) } };
  vm.createContext(box); vm.runInContext(readFileSync(new URL('../google/orders.gs', import.meta.url), 'utf8'), box);
  return { tabs, mail, breakMail: v => mailBroken = v, get: () => box.doGet(), post: body => box.doPost({ postData: { contents: body } }) };
}
export function serve(b, port = 0) {                          // answers with a redirect, the way Google does
  let last = ''; const srv = http.createServer(async (q, r) => {
    if (q.url.startsWith('/echo')) return r.end(last);
    let t = ''; for await (const c of q) t += c; last = q.method === 'POST' ? b.post(t) : b.get();
    r.writeHead(302, { location: '/echo' }).end();
  });
  return new Promise(ok => srv.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}/exec`, close: () => srv.close() })));
}
if (process.argv[2]) { const b = book(); await serve(b, +process.argv[2]); http.createServer((q, r) => r.end(JSON.stringify({ orders: b.tabs.Orders?.rows, sold: b.tabs.Pieces.rows.filter(x => x[3] === 'Sold').map(x => x[2]), mail: b.mail }))).listen(+process.argv[2] + 1, '127.0.0.1'); }
