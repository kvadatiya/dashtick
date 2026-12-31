// List icons: create with suggested emoji, rename + change/none, sync to 2nd client, copy keeps emoji, home cards, title prefix. No OpenAI.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 250)); } return false; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const mk = async () => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'light' }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */
    await c.addInitScript(() => localStorage.setItem('_bktest', '1')); const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message)); return [c, p]; };
  const [cA, A] = await mk(), [cB, B] = await mk();
  const sel = (p) => p.$eval('#emoRow button.on', e => e.getAttribute('data-e'));
  const ttl = (p) => p.textContent('#ttl');
  const newList = async (name, shot) => { await A.goto(BASE + '?bk_test=1'); await A.click('#createBtn'); await A.waitForSelector('#emoRow');
    await A.fill('#rnT', ''); await A.waitForTimeout(80); /* let the touch focus->select() tick run first, as on a real tap */ await A.type('#rnT', name, { delay: 15 }); await A.waitForTimeout(250);
    if (shot) await A.screenshot({ path: OUT + 'after-phone-emoji-picker.png' });
    const s = await sel(A); await A.click('[data-a="save"]'); await until(async () => (await ttl(A)).includes(name));
    const id = new URL(A.url()).searchParams.get('l'); console.log('LISTID', id); return [id, s]; };
  // 1) create: suggestions
  ok((await A.goto(BASE + '?bk_test=1'), true), 'home');
  const [g, sg] = await newList('Weekly groceries'); ok(sg === '🛒', 'grocery suggests 🛒');
  const [j, sj] = await newList('Japan trip packing'); ok(sj === '✈️', 'trip/packing suggests ✈️');
  const [r, sr] = await newList('Road trip to Tahoe', true); ok(sr === '🚗', 'road trip suggests 🚗');
  ok((await ttl(A)).startsWith('🚗'), 'heading shows 🚗 before name');
  ok((await A.title()).startsWith('🚗 Road trip to Tahoe'), 'document title prefixed: ' + await A.title());
  ok(/data:image\/svg\+xml,.*%F0%9F%9A%97/.test(await A.$eval('link[rel="icon"]', e => e.href)), 'favicon shows list emoji');
  await A.fill('#addInput', 'Snacks, Chains, Phone charger'); await A.press('#addInput', 'Enter'); await until(async () => (await A.$$('#items .it')).length === 3);
  // 2) second client sees it
  const url = A.url(); await B.goto(url); ok(await until(async () => (await ttl(B)).startsWith('🚗')), 'device B sees 🚗');
  // 3) rename: manual pick wins over suggestion; None; change
  await A.click('#ttl'); await A.waitForSelector('#emoRow'); ok((await sel(A)) === '🚗', 'rename sheet preselects current 🚗');
  await A.click('#emoRow button.none'); await A.fill('#rnT', 'Tahoe drive'); await A.dispatchEvent('#rnT', 'input');
  ok((await sel(A)) === '', 'manual None is kept even when name suggests 🚗'); await A.click('[data-a="save"]');
  ok(await until(async () => (await ttl(A)) === 'Tahoe drive'), 'None -> heading has no emoji');
  ok(await until(async () => (await ttl(B)) === 'Tahoe drive'), 'None synced to B');
  await A.click('#ttl'); await A.waitForSelector('#emoRow'); await A.click('#emoRow button[data-e="✈️"]'); await A.click('[data-a="save"]');
  ok(await until(async () => (await ttl(B)).startsWith('✈️ Tahoe drive')), 'change to ✈️ synced to B: ' + await ttl(B));
  // 4) copy keeps emoji
  await A.click('#copyBtn'); await A.waitForSelector('.opt'); await A.click('[data-a="docopy"]');
  ok(await until(async () => (await ttl(A)).startsWith('✈️ Tahoe drive (copy)')), 'copy keeps ✈️'); const cp = new URL(A.url()).searchParams.get('l'); console.log('LISTID', cp);
  await A.waitForTimeout(800); await A.click('#ttl'); await A.waitForSelector('#emoRow'); await A.fill('#rnT', ''); await A.waitForTimeout(80); /* let the touch focus->select() tick run first, as on a real tap */ await A.type('#rnT', 'Road trip snacks', { delay: 10 });
  ok((await sel(A)) === '🚗', 'renaming suggests 🚗 too'); await A.click('[data-a="save"]'); await until(async () => (await ttl(A)).startsWith('🚗 Road trip snacks'));
  // 5) home cards
  await A.click('#homeBtn'); await until(async () => (await A.$$('a.lcard')).length >= 4); await A.waitForTimeout(1500);
  const ems = await A.$$eval('a.lcard', e => e.map(x => x.querySelector('.em').textContent + ' ' + x.querySelector('b').textContent));
  ok(['🚗 Road trip snacks', '✈️ Tahoe drive', '✈️ Japan trip packing', '🛒 Weekly groceries'].every(x => ems.includes(x)), 'home cards show icons: ' + ems.join(' | '));
  await A.screenshot({ path: OUT + 'after-phone-emoji-home.png' });
  // 6) API validation: junk emoji rejected
  const api = await A.evaluate(async (id) => { const API = [...document.scripts].map(s => s.textContent).join('').match(/var API="([^"]+)"/)[1];
    const r = await fetch(API + '/lists/' + id + '/ops', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops: [{ op: 'rename', emoji: '<b>hi' }] }) }); return (await r.json()).list.emoji; }, cp);
  ok(api === '', 'server rejects non-emoji icon (stored as none)');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
