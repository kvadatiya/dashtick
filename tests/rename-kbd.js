// Rename/create sheets: on touch (pointer: coarse) the name field is NOT auto-focused; desktop (fine pointer) keeps autofocus. No OpenAI.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 200)); } return false; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const mk = async (o) => { const c = await b.newContext(Object.assign({ deviceScaleFactor: 2 }, o)); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */ await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
    const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message)); return p; };
  const focused = (p) => p.evaluate(() => document.activeElement && document.activeElement.id);
  // touch phone
  const p = await mk({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.goto(BASE + '?bk_test=1'); ok(await p.evaluate(() => matchMedia('(pointer: coarse)').matches), 'phone context is pointer: coarse');
  await p.tap('#createBtn'); await p.waitForSelector('#rnT'); await p.waitForTimeout(400);
  ok((await focused(p)) !== 'rnT', 'create sheet: name field not auto-focused on touch (no keyboard)');
  await p.tap('#rnT'); await p.waitForTimeout(150); ok((await focused(p)) === 'rnT', 'tapping the field focuses it (keyboard opens)');
  ok(await p.evaluate(() => { const i = document.getElementById('rnT'); return i.selectionStart === 0 && i.selectionEnd === i.value.length; }), 'first tap selects the default name for quick replace');
  await p.fill('#rnT', 'Keyboard test'); await p.click('[data-a="save"]'); await until(async () => (await p.textContent('#ttl')).includes('Keyboard test'));
  console.log('LISTID', new URL(p.url()).searchParams.get('l'));
  await p.tap('#ttl'); await p.waitForSelector('#rnT'); await p.waitForTimeout(450);
  ok((await focused(p)) !== 'rnT', 'tapping the title opens rename sheet without focusing the input');
  await p.screenshot({ path: OUT + 'after-phone-rename-nokbd.png' });
  await p.click('[data-a="close"]');
  // desktop keeps autofocus
  const d = await mk({ viewport: { width: 1280, height: 860 } });
  await d.goto(p.url()); await until(async () => (await d.textContent('#ttl')).includes('Keyboard test'));
  await d.click('#ttl'); await d.waitForSelector('#rnT'); await d.waitForTimeout(200);
  ok((await focused(d)) === 'rnT', 'desktop (fine pointer): rename input auto-focused');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
