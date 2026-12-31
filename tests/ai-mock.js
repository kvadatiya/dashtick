// Import + Suggest UI logic with MOCKED AI endpoints (0 OpenAI calls). Real list + real /ops (test-marked).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 200)); } return false; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */
  await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  const calls = { suggest: [], import: [] }; let importMode = 'ok', real = 0;
  const S1 = ['Sunscreen', 'Snacks', 'Water bottles', 'Phone charger', 'Sunglasses', 'Towels', 'First aid kit', 'Hats', 'Playlist', 'Cash', 'Wet wipes', 'Trash bags'];
  await p.route(/.*\/lists\/[A-Za-z0-9]{12}\/(suggest|import)$/, async (route) => {
    const kind = route.request().url().endsWith('suggest') ? 'suggest' : 'import'; const body = JSON.parse(route.request().postData() || '{}'); calls[kind].push(body);
    if (kind === 'suggest') { const n = calls.suggest.length; const list = n === 1 ? S1 : n === 2 ? ['Spare tire check', 'Road atlas', 'Sunscreen'] : [];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ suggestions: list.map(t => ({ text: t, qty: '' })) }) }); }
    if (importMode === 'err') return route.fulfill({ status: 504, contentType: 'application/json', body: JSON.stringify({ error: 'The AI took too long. Try again (shorter text helps).' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ text: 'Tortillas', qty: '8', note: '' }, { text: 'Ground beef', qty: '500 g', note: '' }, { text: 'Limes', qty: '2', note: '' }, { text: 'Cilantro', qty: '', note: 'fresh' }, { text: 'Chips', qty: '', note: '' }] }) });
  });
  const names = () => p.$$eval('#items .it .nm', e => e.map(x => x.textContent));
  await p.goto(BASE + '?bk_test=1'); await p.click('#createBtn'); await p.waitForSelector('#rnT'); await p.fill('#rnT', 'Mock road trip'); await p.click('[data-a="save"]');
  await until(async () => (await p.textContent('#ttl')).includes('Mock road trip')); console.log('LISTID', new URL(p.url()).searchParams.get('l'));
  await p.fill('#addInput', 'Chips, Snacks'); await p.press('#addInput', 'Enter'); await until(async () => (await names()).length === 2);
  ok(await p.isVisible('#suggestBtn') && await p.isVisible('#importBtn'), 'Suggest + Import buttons on list page');
  // ---- suggest ----
  await p.click('#suggestBtn'); await until(async () => (await p.$$('.sgc:not(.sk)')).length === 4);
  const cards = () => p.$$eval('.sgc:not(.sk) .t', e => e.map(x => x.textContent));
  let cs = await cards(); ok(cs.length === 4 && !cs.includes('Snacks'), '4 cards, never an item already on the list: ' + cs.join(', '));
  ok(calls.suggest.length === 1, 'one API call fills 4 slots (buffer of 12)');
  const first = cs[0]; await p.click('.sgc:nth-child(1) [data-a="sg-x"]'); await p.waitForTimeout(150); cs = await cards();
  ok(cs.length === 4 && !cs.includes(first), 'dismiss replaces the card with a new one');
  const addT = cs[1]; await p.click('.sgc:nth-child(2) [data-a="sg-add"]');
  ok(await until(async () => (await names()).includes(addT)), 'Add puts "' + addT + '" on the list'); cs = await cards(); ok(cs.length === 4 && !cs.includes(addT), 'added card replaced');
  for (let i = 0; i < 4; i++) { await p.click('.sgc:nth-child(1) [data-a="sg-x"]'); await p.waitForTimeout(150); }
  ok(await until(async () => calls.suggest.length === 2), 'buffer ran low -> 2nd batch fetched');
  ok(calls.suggest[1].exclude && calls.suggest[1].exclude.length >= 11 && calls.suggest[1].exclude.includes(first) && calls.suggest[1].exclude.includes(addT), '2nd batch excludes shown/added/dismissed (' + (calls.suggest[1].exclude || []).length + ')');
  await p.waitForTimeout(300); cs = await cards(); ok(!cs.includes('Sunscreen') || cs.filter(x => x === 'Sunscreen').length === 1, 'no repeats across batches');
  for (let i = 0; i < 12; i++) { const n = (await p.$$('.sgc:not(.sk) [data-a="sg-x"]')).length; if (!n) break; await p.click('.sgc:not(.sk) [data-a="sg-x"] >> nth=0'); await p.waitForTimeout(150); }
  ok(await until(async () => (await p.textContent('#sgs')).includes('That’s all I’ve got')), '"That’s all I’ve got" when nothing is left (' + calls.suggest.length + ' calls)');
  await p.click('[data-a="close"]'); const nCalls = calls.suggest.length; await p.waitForTimeout(800);
  ok(calls.suggest.length === nCalls && await p.$eval('#scrim', e => e.classList.contains('hidden')), 'closing the pop-up ends the session');
  await p.click('#undoBtn'); ok(await until(async () => !(await names()).includes(addT)), 'Undo removes the suggested item');
  // ---- import ----
  await p.click('#importBtn'); await p.waitForSelector('#impT');
  await p.click('[data-a="imp-go"]'); ok((await p.textContent('.ferr')).includes('Paste some text'), 'empty import -> friendly message');
  await p.setInputFiles('#impFile', { name: 'big.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(4.2 * 1024 * 1024, 1) });
  ok(await until(async () => (await p.textContent('.ferr')).includes('over 4 MB')), 'photo over 4 MB rejected client-side');
  await p.setInputFiles('#impFile', { name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('Taco night: 8 tortillas, 500g ground beef, 2 limes, cilantro, chips') });
  ok(await until(async () => (await p.inputValue('#impT')).includes('Taco night')), '.txt upload fills the text box');
  importMode = 'err'; await p.click('[data-a="imp-go"]'); ok(await until(async () => (await p.textContent('.ferr')).includes('took too long')), 'timeout -> friendly error, text kept: ' + (await p.inputValue('#impT')).slice(0, 10));
  importMode = 'ok'; await p.click('[data-a="imp-go"]'); await until(async () => (await p.$$('.pvi')).length > 0);
  const pv = await p.$$eval('.pvi .t', e => e.map(x => x.textContent)); ok(pv.length === 4 && !pv.some(x => x.startsWith('Chips')), 'preview drops items already on the list: ' + pv.join(' | '));
  ok((await p.$$('.pvi.on')).length === 4, 'all selected by default');
  await p.click('.pvi:has-text("Cilantro")'); ok((await p.textContent('[data-a="imp-add"]')).includes('Add 3 items'), 'untick -> "Add 3 items"');
  await p.click('[data-a="imp-add"]'); ok(await until(async () => ['Tortillas', 'Ground beef', 'Limes'].every(async x => 1) && (await names()).includes('Ground beef') && !(await names()).includes('Cilantro')), 'selected items added: ' + (await names()).join('|'));
  ok(await p.$eval('#items .it:has-text("Ground beef") .q', e => e.textContent === '500 g'), 'qty kept');
  await p.click('#undoBtn'); ok(await until(async () => !(await names()).includes('Ground beef') && !(await names()).includes('Tortillas')), 'one Undo removes the imported batch');
  await p.click('#menuBtn'); ok(await p.isVisible('[data-a="suggest"]') && await p.isVisible('[data-a="import"]'), '⋯ menu has Suggest + Import'); await p.click('[data-a="close"]');
  console.log('real OpenAI calls in this test: 0');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
