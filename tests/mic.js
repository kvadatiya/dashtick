// Mic stream reuse + summary toast. /voice is MOCKED by default (0 OpenAI calls); REAL=1 sends one real voice command (~$0.0007).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 200)); } return false; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + require('./helpers/browser').testAudio()] });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['microphone'] }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */ if (process.env.REAL !== '1') await c.route(/\/voice(\?|$)/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ transcript: 'add milk', summary: { added: ['Milk'] }, undo: [] }) })); /* /voice mocked unless REAL=1 (real = 1 OpenAI voice call) */
  await c.addInitScript(() => { localStorage.setItem('_bktest', '1');
    const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__gum = 0;
    navigator.mediaDevices.getUserMedia = (x) => { window.__gum++; return g(x); }; });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  const gum = () => p.evaluate(() => window.__gum);
  const live = () => p.evaluate(() => typeof stream !== 'undefined');
  const hold = async (ms) => { const bx = await p.locator('#mic').boundingBox(); await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await p.mouse.down(); await p.waitForTimeout(ms); await p.mouse.up(); };
  await p.goto(BASE); await p.click('#createBtn'); await p.waitForSelector('#rnT'); await p.click('[data-a="close"]');
  await until(async () => (await p.textContent('#ttl')) !== '…');
  ok((await gum()) === 0, 'no mic request just by opening a list');
  await hold(450); await p.waitForTimeout(400); const l1 = await p.textContent('#micLbl');
  await hold(450); await p.waitForTimeout(400);
  await hold(450); await p.waitForTimeout(400);
  ok((await gum()) === 1, `3 push-to-talk presses -> getUserMedia called ${await gum()}x (label after 1st: "${l1}")`);
  const url = p.url();
  await p.click('#homeBtn'); await until(async () => await p.isVisible('#createBtn'));
  await p.click('a.lcard'); await until(async () => (await p.textContent('#ttl')) !== '…');
  ok(p.url() === url, 'home -> list via client-side nav (same document)');
  await p.fill('#addInput', 'Bread'); await p.press('#addInput', 'Enter'); await until(async () => (await p.$$('#items .it')).length === 1);
  // one real voice command (summary toast test)
  await hold(6500);
  ok(await until(async () => (await p.isVisible('#toast')) && /\+ /.test(await p.textContent('#toastMsg')), 25000), 'summary toast: ' + (await p.textContent('#toastMsg')));
  ok(!(await p.isVisible('#toast button:has-text("Undo")')) && (await p.$$('#toast #toastUndo')).length === 0, 'no Undo in summary toast');
  await p.screenshot({ path: __dirname + '/redesign/summary.png' });
  const t0 = Date.now(); await until(async () => !(await p.isVisible('#toast')), 5000);
  const gone = Date.now() - t0; ok(gone < 2600, `summary auto-dismissed (~${gone} ms after first seen)`);
  ok(await p.isVisible('#undoBtn') && !(await p.$eval('#undoBtn', e => e.disabled)), 'Undo pill next to mic still active');
  ok((await gum()) === 1, `after home<->list nav + voice command, getUserMedia total = ${await gum()}`);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
