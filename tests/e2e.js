// E2E: two separate "devices" (browser contexts with separate cookie jars/localStorage).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/';
const VOICE = process.env.VOICE === '1';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 300)); } return false; };
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + require('./helpers/browser').testAudio()] });
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['microphone'] }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */
    await c.addInitScript(() => { try { localStorage.setItem('_bktest', '1'); } catch (e) {} }); const p = await c.newPage();
    p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message)); return [c, p]; };
  const [cA, A] = await mk(); const [cB, B] = await mk();
  const names = p => p.$$eval('#items .it .nm', els => els.map(e => e.textContent));
  const struck = p => p.$$eval('#items .it.s .nm', els => els.map(e => e.textContent));

  await A.goto(BASE); ok(await A.isVisible('#createBtn'), 'home shows Create list');
  await A.click('#createBtn'); await A.waitForURL(/\?l=[A-Za-z0-9]{12}/);
  await A.waitForSelector('#rnT'); await A.fill('#rnT', 'E2E Groceries'); await A.click('.emojis button[data-e="🛒"]'); await A.click('[data-a="save"]');
  ok(await until(async () => (await A.textContent('#ttl')).includes('E2E Groceries')), 'create + rename');
  const url = A.url(); const id = new URL(url).searchParams.get('l'); console.log('list', id);
  await A.fill('#addInput', '2 avocados, bananas, Coffee'); await A.press('#addInput', 'Enter');
  ok(await until(async () => (await names(A)).length === 3), 'manual add (3 items, comma split): ' + (await names(A)).join('|'));
  ok(await A.isVisible('#homeBtn'), 'Home button visible top-left');

  // device B opens shared link
  await B.goto(url); ok(await until(async () => (await names(B)).length === 3), 'shared link opens list on device B');
  const ck = (await cB.cookies()).find(c => c.name === 'tl_lists'); ok(ck && decodeURIComponent(ck.value).includes(id), 'device B cookie remembers list');
  await B.click('#homeBtn'); ok(await until(async () => (await B.textContent('#myLists')).includes('E2E Groceries')), 'Home button -> B home page lists the shared list');
  ok(await B.isVisible('#createBtn'), 'B home shows Create list');
  await B.click('a.lcard'); await B.waitForSelector('#items .it');

  // strike on B, appears on A (sync)
  await B.click('#items .it:has-text("Coffee") .ck');
  ok(await until(async () => (await struck(A)).includes('Coffee')), 'strike on B syncs to A');
  await A.click('#items .it:has-text("Coffee") .ck');
  ok(await until(async () => !(await struck(B)).includes('Coffee')), 'unstrike on A syncs to B');
  // per-item delete on A
  await A.click('#items .it:has-text("bananas") .del, #items .it:has-text("Bananas") .del');
  ok(await until(async () => !(await names(B)).some(n => /banana/i.test(n))), 'per-item delete syncs to B');
  ok(await until(async () => (await A.isVisible('#undoBtn'))), 'delete enables Undo');

  if (VOICE) { // real push-to-talk via fake mic (v1.wav: "Add milk and eggs ... We got the bread.")
    await B.fill('#addInput', 'Bread'); await B.press('#addInput', 'Enter'); await until(async () => (await names(B)).includes('Bread'));
    const box = await B.locator('#mic').boundingBox();
    await B.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await B.mouse.down();
    ok(await until(async () => (await B.getAttribute('#mic', 'class')).includes('rec'), 4000), 'hold mic -> recording');
    await B.waitForTimeout(6500); await B.mouse.up();
    ok(await until(async () => (await B.isVisible('#toast')) && (await B.textContent('#toast')).includes('“'), 25000), 'voice toast with transcript: ' + (await B.textContent('#toastMsg')));
    ok(await until(async () => (await names(A)).some(n => /milk/i.test(n)) && (await struck(A)).includes('Bread')), 'voice add+strike synced to A: ' + (await names(A)).join('|'));
    await B.click('#toastUndo');
    ok(await until(async () => !(await names(A)).some(n => /milk/i.test(n)) && !(await struck(A)).includes('Bread')), 'voice Undo reverts (synced to A)');
  }
  // delete all on B (confirm auto-accepted)
  await B.click('#delAllBtn');
  ok(await until(async () => (await A.textContent('#items')).includes('Empty list')), 'Delete all syncs to A');
  // remove from my home on B
  await B.click('#menuBtn'); await B.click('[data-a="forget"]');
  ok(await until(async () => !(await B.textContent('#myLists')).includes('E2E Groceries')), 'remove-from-my-home on B');
  await A.click('#homeBtn'); ok(await until(async () => (await A.textContent('#myLists')).includes('E2E Groceries')), 'list still on A home');
  await A.screenshot({ path: __dirname + '/redesign/home.png' });
  await A.goto(url); await until(async () => (await A.textContent('#ttl')) !== '…'); await A.fill('#addInput', 'Milk, 1 dozen eggs, Bread'); await A.press('#addInput', 'Enter'); ok(await until(async () => (await names(A)).length === 3), "re-open + add: " + (await names(A)).join("|") + " toast=" + (await A.textContent("#toastMsg")));
  await A.click("#items .it:last-child .ck"); await A.waitForTimeout(800); await A.screenshot({ path: __dirname + '/redesign/list.png' });
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
