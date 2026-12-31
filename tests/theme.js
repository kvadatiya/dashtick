// Theme toggle: Auto -> Light -> Dark cycle, persisted, applied before first paint, theme-color updated. No OpenAI.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 250)); } return false; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'light' }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */
  await c.addInitScript(() => { localStorage.setItem('_bktest', '1');
    // record the theme attribute as soon as <body> exists (= before first paint)
    document.addEventListener('readystatechange', () => { if (!window.__early) window.__early = document.documentElement.getAttribute('data-theme') || 'none'; }, { once: true });
    new MutationObserver((m, o) => { if (document.body && !window.__atBody) { window.__atBody = document.documentElement.getAttribute('data-theme') || 'none'; o.disconnect(); } }).observe(document, { childList: true, subtree: true }); });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  const st = () => p.evaluate(() => ({ pref: document.documentElement.getAttribute('data-tpref'), theme: document.documentElement.getAttribute('data-theme'),
    bg: getComputedStyle(document.body).backgroundColor, tc: [...document.querySelectorAll('meta[name="theme-color"]')].map(m => m.content).join(','),
    lbl: document.querySelector('#themeBtnHome').getAttribute('aria-label') }));
  await p.goto(BASE + '?bk_test=1');
  let s = await st(); ok(s.pref === 'auto' && !s.theme && /Auto/.test(s.lbl), 'default Auto: ' + s.lbl);
  ok(await p.isVisible('#themeBtnHome'), 'toggle visible on home');
  await p.click('#themeBtnHome'); s = await st(); ok(s.pref === 'light' && s.theme === 'light' && s.tc === '#f6f3ee,#f6f3ee', 'tap -> Light, theme-color ' + s.tc);
  await p.click('#themeBtnHome'); s = await st(); ok(s.pref === 'dark' && s.bg.includes('19, 17, 16') && s.tc === '#131110,#131110', 'tap -> Dark (bg ' + s.bg + ')');
  ok(await p.evaluate(() => localStorage.getItem('tl_theme')) === 'dark', 'choice saved in localStorage');
  const ck = (await c.cookies()).find(x => x.name === 'tl_theme');
  ok(ck && ck.value === 'dark' && ck.path === '/' && ck.sameSite === 'Lax' && (ck.secure || !BASE.startsWith('https')) && ck.expires - Date.now() / 1000 > 360 * 86400, 'tl_theme cookie set (dark, Path=/, Lax, ' + (ck && ck.secure ? 'Secure, ' : '') + '~' + (ck ? Math.round((ck.expires - Date.now() / 1000) / 86400) : 0) + ' days)');
  await p.reload(); ok((await p.evaluate(() => window.__atBody)) === 'dark', 'dark applied before body/first paint after reload');
  await p.evaluate(() => localStorage.removeItem('tl_theme')); await p.reload();
  ok((await p.evaluate(() => window.__atBody)) === 'dark' && (await p.evaluate(() => document.documentElement.getAttribute('data-tpref'))) === 'dark', 'cookie alone keeps Dark (localStorage cleared), before first paint');
  await c.clearCookies({ name: 'tl_theme' }); await p.evaluate(() => localStorage.setItem('tl_theme', 'light')); await p.reload();
  ok((await p.evaluate(() => window.__atBody)) === 'light' && ((await c.cookies()).find(x => x.name === 'tl_theme') || {}).value === 'light', 'localStorage fallback works and re-creates the cookie');
  await p.click('#themeBtnHome'); await p.waitForTimeout(200); // light -> dark
  ok((await p.evaluate(() => localStorage.getItem('tl_theme'))) === 'dark' && ((await c.cookies()).find(x => x.name === 'tl_theme') || {}).value === 'dark', 'tap writes both cookie and localStorage');
  // create a list (test-marked) and check the toggle on the list page
  await p.click('#createBtn'); await p.waitForSelector('#rnT'); await p.fill('#rnT', 'Weekend groceries'); await p.click('[data-a="save"]');
  await until(async () => (await p.textContent('#ttl')).includes('Weekend')); console.log('LISTID', new URL(p.url()).searchParams.get('l'));
  ok(await p.isVisible('#themeBtnList'), 'toggle visible in list top bar');
  await p.fill('#addInput', '2 avocados, Oat milk, Sourdough bread, 1 dozen eggs, Coffee beans, Lemons'); await p.press('#addInput', 'Enter');
  await until(async () => (await p.$$('#items .it')).length === 6); await p.click('#items .it:has-text("Lemons") .ck'); await p.waitForTimeout(1200);
  await p.screenshot({ path: OUT + 'after-phone-theme-dark.png' });
  await p.click('#themeBtnList'); s = await st(); ok(s.pref === 'auto' && !s.theme, 'tap -> back to Auto');
  await p.click('#themeBtnList'); s = await st(); ok(s.pref === 'light', 'tap -> Light on list page'); await p.waitForTimeout(600);
  await p.screenshot({ path: OUT + 'after-phone-theme-light.png' });
  // forced Light wins over a dark system setting
  await p.emulateMedia({ colorScheme: 'dark' }); s = await st(); ok(s.bg.includes('246, 243, 238'), 'Light overrides system dark');
  await p.click('#themeBtnList'); await p.click('#themeBtnList'); s = await st(); ok(s.pref === 'auto' && s.bg.includes('19, 17, 16') && s.tc === '#f6f3ee,#131110', 'Auto follows system dark; theme-color metas restored');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
