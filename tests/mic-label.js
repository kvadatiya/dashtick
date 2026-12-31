// Mic hint label: exact text, one line, readable size at 360 & 390; recording text one line too. No AI calls.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const API = (process.env.API_URL || process.env.API || 'http://localhost:3000');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 200)); } return false; };
const post = (path, body) => fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ noAi: true }, body)) }).then(r => r.json());
const LABEL = 'Tap or hold to talk in any language to add and remove items';
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const l = await post('/lists', { title: 'Weekend groceries' }); console.log('LISTID', l.id);
  await post('/lists/' + l.id + '/ops', { ops: ['Milk', 'Eggs', 'Bananas', 'Bread'].map(t => ({ op: 'add', text: t })) });
  for (const w of [360, 375, 390]) {
    const c = await b.newContext({ viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
    await c.route(/\/(categorize|voice)(\?|$)/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }));
    const p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message));
    await p.goto(BASE + '?l=' + l.id); await until(async () => (await p.$$('#items .it')).length === 4);
    const m = () => p.$eval('#micLbl', e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { t: e.textContent, fs: parseFloat(cs.fontSize), h: r.height, lh: parseFloat(cs.fontSize) * 1.6, l: r.left, r: r.right, sw: e.scrollWidth, cw: e.clientWidth, vw: innerWidth }; });
    let x = await m();
    ok(x.t === LABEL, `${w}px: label text is exactly "${LABEL}"`);
    ok(x.fs >= 11.5 && x.fs <= 13, `${w}px: font size ${x.fs.toFixed(2)}px within 11.5–13px`);
    ok(x.h <= x.lh && x.sw <= x.cw + 1 && x.l >= 0 && x.r <= x.vw, `${w}px: one line, not truncated, inside screen (h ${x.h.toFixed(0)}px, text ${x.sw}/${x.cw}px, ${x.l.toFixed(0)}–${x.r.toFixed(0)} of ${x.vw})`);
    await p.screenshot({ path: OUT + `after-phone-mic-label-${w}.png` });
    // recording state uses the same element/CSS
    await p.$eval('#micLbl', e => { e.textContent = 'Listening… 0:12 — release to send'; e.className = 'miclbl rec'; });
    x = await m(); ok(x.h <= x.lh && x.sw <= x.cw + 1 && x.l >= 0 && x.r <= x.vw, `${w}px: recording text "${x.t}" on one line`);
    await p.$eval('#micLbl', e => { e.textContent = 'Listening… 0:12 — tap to stop'; e.className = 'miclbl rec'; });
    x = await m(); ok(x.h <= x.lh && x.sw <= x.cw + 1 && x.l >= 0 && x.r <= x.vw, `${w}px: toggle text "${x.t}" on one line`);
    if (w === 390) await p.screenshot({ path: OUT + 'after-phone-mic-label-rec.png' });
    await c.close();
  }
  console.log('CLEANUP', l.id); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
