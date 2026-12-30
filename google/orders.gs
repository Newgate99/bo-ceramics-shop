// Ceramics orders. Lives inside the "Ceramics catalogue" Google Sheet (Extensions > Apps Script).
// The website asks it what is still available, and sends it each order. It then:
//   1. checks the pieces are still "Available" in the Pieces tab, takes their prices from it, and marks them "Sold"
//   2. writes the order in the Orders tab
//   3. emails it to you
const SEND_TO = 'h.bo.designstudios@gmail.com';

function doGet() {
  const { rows, col } = pieces_(), left = {}, price = {};
  rows.forEach(r => {
    const name = String(r[col.Name]).trim(), p = price_(r, col);
    if (name) { left[name] = left_(r, col); if (p) price[name] = p; }
  });
  return reply_({ ok: true, left, price });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return reply_({ error: 'busy' });     // one order at a time, so nothing sells twice
  let o, sheet, row;
  try {
    o = JSON.parse(e.postData.contents);
    if (!o.ref || !o.name || !o.email || !o.address || !Array.isArray(o.items) || !o.items.length) return reply_({ error: 'bad_request' });
    sheet = orders_();
    const last = sheet.getLastRow();
    if (last > 1 && sheet.getRange(2, 2, last - 1, 1).getValues().some(r => r[0] === o.ref)) return reply_({ ok: true });   // same order sent twice
    const p = pieces_(), found = o.items.map(i => p.rows.findIndex(r => String(r[p.col.Name]).trim() === i.name));
    const gone = o.items.filter((i, n) => found[n] < 0 || left_(p.rows[found[n]], p.col) < 1).map(i => i.name);
    if (gone.length) return reply_({ error: 'sold', pieces: gone });
    o.items.forEach((i, n) => { i.price = price_(p.rows[found[n]], p.col) || Number(i.price); });      // the Sheet's price wins
    if (o.items.some(i => !(i.price > 0))) return reply_({ error: 'failed' });
    o.total = Math.round((o.items.reduce((t, i) => t + i.price, 0) + Number(o.delivery)) * 100) / 100;
    if (typeof o.seen === 'number' && Math.abs(o.seen - o.total) > 0.001) return reply_({ error: 'price' });   // the shopper was shown an older price

    row = last + 1;
    sheet.getRange(row, 1, 1, 9).setValues([[new Date(), o.ref, o.items.map(i => i.name).join('\n'), Number(o.total), text_(o.name), text_(o.email), text_(o.phone), text_(o.address), 'New']]);
    found.forEach(n => {
      const q = Number(p.rows[n][p.col.Quantity]) || 1;
      if (q > 1) p.sheet.getRange(n + 2, p.col.Quantity + 1).setValue(q - 1);
      else p.sheet.getRange(n + 2, p.col.Status + 1).setValue('Sold');
    });
    SpreadsheetApp.flush();
  } catch (err) {
    console.error(err);
    return reply_({ error: 'failed' });
  } finally {
    lock.releaseLock();
  }
  try { mail_(o); }
  catch (err) { console.error(err); sheet.getRange(row, 9).setValue('New (email to you failed)'); }
  return reply_({ ok: true });
}

function mail_(o) {
  const lines = o.items.map(i => i.name + ', £' + (i.price % 1 ? i.price.toFixed(2) : i.price));
  MailApp.sendEmail({
    to: SEND_TO, replyTo: o.email, name: 'Ceramics website',
    subject: 'New order from ' + o.name + ': ' + o.items.map(i => i.name).join(', '),
    body: lines.join('\n') + '\nUK delivery, £' + Number(o.delivery).toFixed(2) + '\nTotal, £' + Number(o.total).toFixed(2) +
      '\n\nName: ' + o.name + '\nEmail: ' + o.email + '\nPhone: ' + (o.phone || 'not given') + '\n\nDelivery address:\n' + o.address +
      '\n\nThese are now marked Sold in the Sheet and on the website. If the sale falls through, change the Status back to Available.\nReply to this email to write to ' + o.name + '.'
  });
}

function pieces_() {
  const sheet = SpreadsheetApp.getActive().getSheetByName('Pieces'), all = sheet.getDataRange().getValues(), col = {};
  all[0].forEach((h, i) => col[String(h).trim()] = i);
  if (col.Name === undefined || col.Status === undefined) throw new Error('The Pieces tab needs Name and Status columns');
  return { sheet, col, rows: all.slice(1) };
}
function left_(r, col) {
  if (String(r[col.Status]).trim().toLowerCase() !== 'available') return 0;
  const q = r[col.Quantity]; return q === '' || q === undefined ? 1 : Math.max(0, Number(q) || 0);
}
// The price in the Sheet. 0 means blank or mistyped, and the website then keeps its own saved price.
function price_(r, col) {
  const k = Object.keys(col).find(h => /^price/i.test(h)); if (!k) return 0;
  const v = r[col[k]], n = typeof v === 'number' ? v : Number(String(v).replace(/[£,\s]/g, '') || 0);
  return n >= 1 && n <= 1000 ? Math.round(n * 100) / 100 : 0;
}
function orders_() {
  const book = SpreadsheetApp.getActive(); let s = book.getSheetByName('Orders');
  if (!s) {
    s = book.insertSheet('Orders', book.getNumSheets());
    s.getRange(1, 1, 1, 9).setValues([['Date', 'Reference', 'Pieces', 'Total (£)', 'Name', 'Email', 'Phone', 'Address', 'Progress']]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}
function text_(v) { return v ? "'" + v : ''; }                    // keeps phone numbers and anything starting with = as plain text
function reply_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Run this once from the editor to give permission. It sends you a test email and changes nothing in the Sheet.
function test() {
  const n = pieces_().rows.length; orders_();
  MailApp.sendEmail(SEND_TO, 'Ceramics website: test', 'It works. I can see ' + n + ' pieces in your Sheet.');
}
