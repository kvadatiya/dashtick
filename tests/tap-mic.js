// Smart mic: tap = toggle (stop icon + "Listening…" tag, tap again to send), hold >= 350 ms = walkie-talkie.
// /voice is MOCKED (0 OpenAI calls). Fake mic device plays generated test audio or TEST_AUDIO.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const API = (process.env.API_URL || process.env.API || 'http://localhost:3000');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 100)); } return false; };
const post = (path, body) => fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ noAi: true }, body)) }).then(r => r.json());
(async () => {
  const l = await post('/lists', { title: 'Weekend groceries' }); console.log('CLEANUP', l.id);
  await post('/lists/' + l.id + '/ops', { ops: ['Milk', 'Eggs', 'Bananas', 'Bread'].map(t => ({ op: 'add', text: t })) });
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + require('./helpers/browser').testAudio()] });
  let voice = [];
  const mk = async (scheme, extra) => { const c = await b.newContext(Object.assign({ viewport: { width: 375, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme, permissions: ['microphone'] }, extra || {}));
    await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
    await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }));
    await c.route(/\/voice(\?|$)/, r => { voice.push(r.request().postDataBuffer().length); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ transcript: 'add coffee', summary: { added: ['Coffee'] }, undo: [] }) }); });
    const p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message));
    await p.goto(BASE + '?l=' + l.id); await until(async () => (await p.$$('#items .it')).length === 4); return p; };
  const st = p => p.evaluate(() => { const m = document.getElementById('mic'), vis = s => getComputedStyle(m.querySelector(s)).display !== 'none';
    return { rec: m.classList.contains('rec'), tog: m.classList.contains('tog'), stop: vis('.i-stop'), micI: vis('.i-mic'), tag: +getComputedStyle(m.querySelector('.ltag')).opacity, pressed: m.getAttribute('aria-pressed'), aria: m.getAttribute('aria-label'), lbl: document.getElementById('micLbl').textContent }; });
  const box = async p => { const bx = await p.locator('#mic').boundingBox(); return [bx.x + bx.width / 2, bx.y + bx.height / 2]; };
  const press = async (p, ms) => { const [x, y] = await box(p); await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(ms); await p.mouse.up(); };
  for (const scheme of ['light', 'dark']) {
    const p = await mk(scheme); voice = [];
    let s = await st(p);
    ok(s.lbl === 'Tap or hold to talk in any language to add and remove items' && s.micI && !s.stop && s.tag === 0 && s.pressed === 'false', `${scheme}: idle label/icon/aria: "${s.lbl}"`);
    await p.screenshot({ path: OUT + `after-phone-${scheme}-mic-idle.png` });
    // warm-up (first stream acquisition)
    await press(p, 100); await p.waitForTimeout(500); await press(p, 80); await until(async () => !(await st(p)).rec); await p.waitForTimeout(400); voice = [];
    // TAP -> toggle
    await press(p, 120); ok(await until(async () => (await st(p)).rec), `${scheme}: tap starts recording`);
    await p.waitForTimeout(500); s = await st(p);
    ok(s.tog && s.stop && !s.micI, `${scheme}: tap -> stop (square) icon shown`);
    ok(s.tag > 0.9 && /tap to stop/.test(s.lbl) && s.pressed === 'true' && s.aria === 'Stop recording and send', `${scheme}: "Listening…" tag visible, label "${s.lbl}", aria-pressed=true`);
    const tg = await p.$eval('#mic .ltag', e => { const r = e.getBoundingClientRect(); return { t: e.textContent, h: r.height, l: r.left, r: r.right, vw: innerWidth }; });
    ok(tg.t === 'Listening...' && tg.h < 26 && tg.l > 0 && tg.r < tg.vw, `${scheme}: floating tag "${tg.t}" small (h ${tg.h | 0}px) and on screen`);
    const dock = await p.$eval('.microw', e => e.getBoundingClientRect().height);
    await p.screenshot({ path: OUT + `after-phone-${scheme}-mic-toggle.png` });
    await p.waitForTimeout(900); ok((await st(p)).rec, `${scheme}: still recording after release (toggle mode)`);
    await press(p, 90); ok(await until(async () => voice.length === 1), `${scheme}: second tap stops + sends (${voice[0]} bytes)`);
    s = await st(p); ok(!s.rec && !s.tog && s.micI && s.pressed === 'false', `${scheme}: back to mic icon, aria-pressed=false`);
    ok(await until(async () => /Coffee/.test(await p.textContent('#toastMsg'))), `${scheme}: result toast shown`);
    await until(async () => (await st(p)).lbl.startsWith('Tap or hold'));
    if (scheme === 'dark') { ok(Math.abs(dock - await p.$eval('.microw', e => e.getBoundingClientRect().height)) < 1, 'tag does not change the mic row height'); await p.close(); continue; }
    // HOLD -> walkie-talkie
    const [x, y] = await box(p); await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(1500); s = await st(p);
    ok(s.rec && !s.tog && s.micI && s.tag === 0 && /release to send/.test(s.lbl), `hold: walkie-talkie (mic icon, no tag), label "${s.lbl}"`);
    await p.mouse.up(); ok(await until(async () => voice.length === 2), 'hold -> release sends');
    ok(!(await st(p)).rec, 'hold: stopped on release');
    await until(async () => (await st(p)).lbl.startsWith('Tap or hold'));
    // accidental quick double tap -> discarded, no AI call
    await press(p, 60); await p.waitForTimeout(150); await press(p, 60); await p.waitForTimeout(800);
    s = await st(p); ok(voice.length === 2 && !s.rec && /Too short/.test(s.lbl), `quick double tap discarded without a /voice call ("${s.lbl}")`);
    // keyboard: Enter toggles
    await p.focus('#mic'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); s = await st(p);
    ok(s.rec && s.tog, 'Enter: starts toggle recording');
    await p.waitForTimeout(900); await p.keyboard.press('Enter'); ok(await until(async () => voice.length === 3), 'Enter again: stops + sends');
    await until(async () => (await st(p)).lbl.startsWith('Tap or hold'));
    // max duration auto-stop (shortened for the test)
    await p.evaluate(() => { window.__tlMaxRecMs = 1500; }); await press(p, 100);
    ok(await until(async () => voice.length === 4, 5000), 'toggle mode auto-stops at max duration and sends (' + voice.length + ', ' + JSON.stringify(await st(p)) + ')');
    await p.evaluate(() => { delete window.__tlMaxRecMs; }); await until(async () => (await st(p)).lbl.startsWith('Tap or hold'));
    // page hidden -> stops
    await press(p, 100); await until(async () => (await st(p)).rec); await p.waitForTimeout(900);
    await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    ok(await until(async () => !(await st(p)).rec && voice.length === 5), 'page hidden -> toggle recording stops (and sends what was said)');
    await p.close();
  }
  // reduced motion: dots static
  const r = await mk('light', { reducedMotion: 'reduce' });
  const an = await r.$$eval('#mic .ltag i', e => e.map(x => getComputedStyle(x).animationName + '/' + getComputedStyle(x).opacity));
  ok(an.every(a => a === 'none/1'), 'prefers-reduced-motion: static dots ' + an.join(','));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
