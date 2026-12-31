// Copy to new list: default copies only open items; option copies all (unchecked); new list remembered + navigated.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 250)); } return false; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */
  await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  const names = () => p.$$eval('#items .it .nm', e => e.map(x => x.textContent));
  const struck = () => p.$$eval('#items .it.s .nm', e => e.map(x => x.textContent));
  const lid = () => new URL(p.url()).searchParams.get('l');
  await p.goto(BASE + '?bk_test=1'); await p.click('#createBtn'); await p.waitForSelector('#rnT');
  await p.fill('#rnT', 'Copy Test Weekly'); await p.click('[data-a="save"]');
  await until(async () => (await p.textContent('#ttl')).includes('Copy Test Weekly'));
  const src = lid(); console.log('LISTID', src);
  ok(!(await p.isVisible('#copyBtn')), 'Copy hidden on empty list');
  await p.fill('#addInput', 'Milk, 2 avocados, Bread'); await p.press('#addInput', 'Enter'); await until(async () => (await names()).length === 3);
  await p.click('#items .it:has-text("Bread") .ck'); await until(async () => (await struck()).includes('Bread'));
  ok(await p.isVisible('#copyBtn'), 'Copy to new list button visible');
  await p.click('#copyBtn'); await p.waitForSelector('.opt');
  ok(await p.$eval('.opt[data-a="o-open"]', e => e.classList.contains('on')), 'default option = only items still to get');
  await p.click('[data-a="docopy"]');
  ok(await until(async () => lid() !== src && (await p.textContent('#ttl')).includes('Copy Test Weekly (copy)')), 'navigated to new list "(copy)"');
  const c1 = lid(); console.log('LISTID', c1);
  ok(await until(async () => { const n = await names(); return n.length === 2 && n.includes('Milk') && n.includes('Avocados'); }), 'copy has only active items: ' + (await names()).join('|'));
  ok(await p.$eval('#items .it:has-text("Avocados") .q', e => e.textContent === '2'), 'qty preserved');
  ok(await until(async () => (await p.textContent('#toastMsg')).includes('Copied')), 'copied toast shown');
  await p.click('#homeBtn'); await until(async () => (await p.$$('a.lcard')).length >= 2);
  ok((await p.textContent('#myLists')).includes('Copy Test Weekly (copy)') && (await p.textContent('#myLists')).includes('Copy Test Weekly'), 'both lists remembered on home');
  const ck = (await c.cookies()).find(x => x.name === 'tl_lists'); ok(ck && decodeURIComponent(ck.value).includes(c1), 'copy saved in tl_lists cookie');
  // include crossed-off option via menu
  await p.goto(BASE + '?l=' + src); await until(async () => (await names()).length === 3);
  await p.click('#menuBtn'); await p.click('[data-a="copy"]'); await p.waitForSelector('.opt'); await p.click('.opt[data-a="o-all"]');
  ok(await p.$eval('.opt[data-a="o-all"]', e => e.classList.contains('on')), 'can switch to include crossed-off');
  await p.click('[data-a="docopy"]'); await until(async () => lid() !== src);
  const c2 = lid(); console.log('LISTID', c2);
  ok(await until(async () => (await names()).length === 3 && (await struck()).length === 0), 'all 3 copied, all unchecked: ' + (await names()).join('|'));
  await p.goto(BASE + '?l=' + src); await until(async () => (await names()).length === 3);
  ok((await struck()).includes('Bread'), 'source list unchanged');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
