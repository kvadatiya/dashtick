// Action pill row fits on one line (all 4 pills visible) at 360 and 390px; Duplicates right before Delete all. No OpenAI.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 200)); } return false; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */
  await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto(BASE + '?bk_test=1'); await p.click('#createBtn'); await p.waitForSelector('#rnT'); await p.fill('#rnT', 'Weekend groceries'); await p.click('[data-a="save"]');
  await until(async () => (await p.textContent('#ttl')).includes('Weekend')); console.log('LISTID', new URL(p.url()).searchParams.get('l'));
  await p.fill('#addInput', '2 avocados, Oat milk, Sourdough bread, 1 dozen eggs, Coffee beans, Lemons'); await p.press('#addInput', 'Enter');
  await until(async () => (await p.$$('#items .it')).length === 6); await p.click('#items .it:has-text("Lemons") .ck'); await p.waitForTimeout(600);
  for (const w of [390, 360]) {
    await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const ids = ['copyBtn', 'clearBtn', 'dedupeBtn', 'delAllBtn'], bs = ids.map(i => document.getElementById(i).getBoundingClientRect()), row = document.querySelector('.chips');
      return { tops: bs.map(x => Math.round(x.top)), lefts: bs.map(x => Math.round(x.left)), rights: bs.map(x => Math.round(x.right)), sw: row.scrollWidth, cw: row.clientWidth, vw: innerWidth,
        order: [...row.children].map(e => e.id), labels: ids.map(i => document.getElementById(i).getAttribute('aria-label') || document.getElementById(i).textContent) }; });
    ok(new Set(r.tops).size === 1, `${w}px: all 4 pills on one line (tops ${r.tops})`);
    ok(r.rights[3] <= r.vw - 16 && r.lefts[0] >= 16 && r.sw <= r.cw, `${w}px: Delete all fully visible, ${r.vw - r.rights[3]}px from edge, no scrolling needed (${r.sw}/${r.cw})`);
    ok(r.order.indexOf('dedupeBtn') + 1 === r.order.indexOf('delAllBtn'), `${w}px: Duplicates right before Delete all; labels: ${r.labels.join(' / ')}`);
    await p.screenshot({ path: OUT + (w === 390 ? 'after-phone-actions-row.png' : 'after-phone-actions-row-360.png') });
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
