// Stable order/categories across reloads + devices; only the circle checks an item (mocked AI, 0 OpenAI calls).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const API = (process.env.API_URL || process.env.API || 'http://localhost:3000');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 150)); } return false; };
const post = (path, body) => fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ noAi: true }, body)) }).then(r => r.json());
const getL = id => fetch(API + '/lists/' + id).then(r => r.json());
(async () => {
  const l = await post('/lists', { title: 'Hawaii trip test' }); console.log('CLEANUP', l.id);
  const seed = [['Rain jackets', 'Clothes'], ['Stroller', 'Baby & Kids'], ['Passports', 'Documents'], ['Hoodies', 'Clothes'], ['Cameras', 'Electronics'], ['Diaper bag', 'Baby & Kids'], ['Sunglasses', 'Clothes'], ['Medical kit', 'Health'], ['Charger', 'Electronics'], ['Wipes', 'Baby & Kids']];
  await post('/lists/' + l.id + '/ops', { ops: seed.map(([t, c]) => ({ op: 'add', text: t, catName: c })) });
  const L0 = await getL(l.id); await post('/lists/' + l.id + '/ops', { ops: [{ op: 'strike', id: L0.items.find(i => i.text === 'Hoodies').id }] });
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  let catCalls = 0;
  const mk = async (scheme) => { const c = await b.newContext({ viewport: { width: 375, height: 900 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme });
    await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
    await c.route(/\/categorize$/, r => { catCalls++; return r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }); });
    await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); });
    const p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message)); return p; };
  const snap = p => p.$$eval('#items > *', es => es.map(e => e.classList.contains('cath') ? 'H:' + e.querySelector('.cnm').textContent : e.classList.contains('divider') ? 'DONE' : e.classList.contains('it') ? e.querySelector('.nm').textContent : '?').join(' | '));
  const A = await mk('light'), B = await mk('dark');
  const seen = [];
  for (let k = 0; k < 6; k++) { await A.goto(BASE + '?l=' + l.id); await until(async () => (await A.$$('#items .it')).length === 10); await A.waitForTimeout(k === 0 ? 2200 : 400); seen.push(await snap(A)); }
  ok(seen.every(x => x === seen[0]), '6 reloads: identical order + categories: ' + seen[0]);
  await B.goto(BASE + '?l=' + l.id); await until(async () => (await B.$$('#items .it')).length === 10); await B.waitForTimeout(800);
  ok((await snap(B)) === seen[0], 'second browser (dark) shows the same order + categories');
  ok(catCalls === 0, 'no auto-organize call when every item already has a category (calls: ' + catCalls + ')');
  const st = await getL(l.id); ok(JSON.stringify(st.items.map(i => [i.id, i.cat])) === JSON.stringify(L0.items.map(i => [i.id, i.cat])), 'stored item order and categories unchanged after all the loads');
  // ---- tap behaviour ----
  const struck = (p, t) => p.$eval(`#items .it:has-text("${t}")`, e => e.classList.contains('s'));
  const h0 = await A.$eval('#items .it:has-text("Stroller")', e => e.getBoundingClientRect().height);
  await A.click('#items .it:has-text("Stroller") .nm'); await A.waitForTimeout(700);
  ok(!(await struck(A, 'Stroller')), 'tapping the item text does NOT check it');
  const bx = await A.locator('#items .it:has-text("Stroller") .tx').boundingBox(); await A.mouse.click(bx.x + bx.width - 10, bx.y + bx.height / 2); await A.waitForTimeout(500);
  ok(!(await struck(A, 'Stroller')), 'tapping empty row space does NOT check it');
  ok((await getL(l.id)).items.find(i => i.text === 'Stroller').struck === false, 'server agrees: not struck');
  // circle hit area >= 36px (tap 16px off-center still hits the circle)
  const ck = await A.locator('#items .it:has-text("Stroller") .ck').boundingBox(); const cx = ck.x + ck.width / 2, cy = ck.y + ck.height / 2;
  const hits = await A.evaluate(([x, y]) => [[-16, 0], [16, 0], [0, -16], [0, 16]].map(([dx, dy]) => { const e = document.elementFromPoint(x + dx, y + dy); return !!(e && e.closest('.ck')); }), [cx, cy]);
  ok(hits.every(Boolean), 'circle tap target ≥ 36px (hits at ±16px: ' + hits.join(',') + ')');
  await A.mouse.click(cx + 14, cy); ok(await until(async () => await struck(A, 'Stroller')), 'tapping the circle (near its edge) checks the item');
  ok(await until(async () => (await getL(l.id)).items.find(i => i.text === 'Stroller').struck === true), 'server: Stroller struck');
  await A.click('#items .it.s:has-text("Hoodies") .nm'); await A.waitForTimeout(600); ok(await struck(A, 'Hoodies'), 'tapping a done item\'s text does not uncheck it');
  await A.click('#items .it.s:has-text("Hoodies") .ck'); ok(await until(async () => !(await struck(A, 'Hoodies'))), 'tapping a done item\'s circle unchecks it');
  const h1 = await A.$eval('#items .it:has-text("Passports")', e => e.getBoundingClientRect().height); ok(Math.abs(h1 - h0) < 1, `row height unchanged (${h0}px)`);
  await A.focus('#items .it:has-text("Passports") .ck'); await A.keyboard.press(' '); ok(await until(async () => await struck(A, 'Passports')), 'keyboard: Space on the focused circle checks');
  ok(await A.$eval('#items .it:has-text("Passports") .ck', e => e.getAttribute('role') === 'checkbox' && e.getAttribute('aria-checked') === 'true'), 'circle is an accessible checkbox (aria-checked=true)');
  await A.screenshot({ path: OUT + 'after-phone-light-circle-tap.png' });
  // long-press on text still opens the edit menu, and doesn't strike
  const cb = await A.locator('#items .it:has-text("Cameras") .tx').boundingBox(); await A.mouse.move(cb.x + 20, cb.y + cb.height / 2); await A.mouse.down(); await A.waitForTimeout(700); await A.mouse.up();
  ok(await until(async () => (await A.textContent('#sheet h3')) === 'Edit “Cameras”'), 'long-press on text still opens the edit menu');
  await A.click('#sheet [data-a="close"]'); await A.waitForTimeout(300); ok(!(await struck(A, 'Cameras')), 'long-press did not strike');
  // order still identical after changes in both browsers
  await B.reload(); await until(async () => (await B.$$('#items .it')).length === 10); await B.waitForTimeout(600); await A.reload(); await until(async () => (await A.$$('#items .it')).length === 10); await A.waitForTimeout(600);
  ok((await snap(A)) === (await snap(B)), 'after edits both browsers match: ' + (await snap(A)));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
