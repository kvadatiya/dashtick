// REAL OpenAI calls (budget: 3 imports + 3 suggest batches) + screenshots. Live site, test-marked lists.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 250)); } return false; };
const MAX_REAL = 8; let real = 0;
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const mk = async (w, scheme) => { const c = await b.newContext({ viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme || 'light' }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */
    await c.addInitScript(() => localStorage.setItem('_bktest', '1')); const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message));
    await p.route(/.*\/lists\/[A-Za-z0-9]{12}\/(suggest|import)$/, r => { real++; console.log('  real AI call #' + real, r.request().url().split('/').pop()); if (real > MAX_REAL) return r.abort(); return r.continue(); });
    return [c, p]; };
  const names = (p) => p.$$eval('#items .it .nm', e => e.map(x => x.textContent));
  const newList = async (p, name, items) => { await p.goto(BASE + '?bk_test=1'); await p.click('#createBtn'); await p.waitForSelector('#rnT'); await p.fill('#rnT', name); await p.click('[data-a="save"]');
    await until(async () => (await p.textContent('#ttl')).includes(name)); console.log('LISTID', new URL(p.url()).searchParams.get('l'));
    if (items) { await p.fill('#addInput', items); await p.press('#addInput', 'Enter'); await until(async () => (await names(p)).length === items.split(',').length); } };
  const SKIP = process.env.SKIP === '1';
  if (!SKIP) {
  // 1) emoji padding at 390 and 360
  for (const w of [390, 360]) { const [c, p] = await mk(w); await p.goto(BASE + '?bk_test=1'); await p.click('#createBtn'); await p.waitForSelector('#emoRow'); await p.waitForTimeout(500);
    console.log('LISTID', new URL(p.url()).searchParams.get('l'));
    const g = await p.evaluate(() => { const r = document.getElementById('emoRow'), bs = r.querySelectorAll('button'), f = bs[0].getBoundingClientRect(), l = bs[bs.length - 1];
      r.scrollLeft = 99999; const lr = l.getBoundingClientRect(); return { first: f.left, sheetPad: parseFloat(getComputedStyle(document.getElementById('sheet')).paddingLeft), lastRight: innerWidth - lr.right }; });
    ok(Math.abs(g.first - g.sheetPad) < 1.5 && g.lastRight >= 17, `${w}px: first emoji inset ${g.first}px (= sheet padding ${g.sheetPad}px), last emoji ${g.lastRight.toFixed(0)}px from edge when scrolled to end`);
    await p.waitForTimeout(400); await p.screenshot({ path: OUT + `after-phone-emoji-padding${w === 390 ? '' : '-360'}-end.png` });
    await p.evaluate(() => document.getElementById('emoRow').scrollLeft = 0); await p.waitForTimeout(400); await p.screenshot({ path: OUT + `after-phone-emoji-padding${w === 390 ? '' : '-360'}.png` }); await c.close(); }
  var [cc, pp] = await mk(390); const p0 = pp; { const p = p0;
  // 2) real text import #1 (recipe)
  await newList(p, 'Taco night', 'Chips');
  await p.click('#importBtn'); await p.waitForSelector('#impT');
  await p.fill('#impT', "Easy beef tacos (serves 4)\nIngredients: 1 lb ground beef, 1 packet taco seasoning, 8 small flour tortillas, 1 cup shredded cheddar, 2 tomatoes diced, 1 head of lettuce, sour cream, 2 limes, a handful of fresh cilantro, tortilla chips to serve.\nBrown the beef for 6 minutes, add seasoning and 2/3 cup water, simmer 5 min. Warm tortillas and assemble. Enjoy!");
  await p.dispatchEvent('#impT', 'input'); await p.screenshot({ path: OUT + 'after-phone-import.png' });
  let t0 = Date.now(); await p.click('[data-a="imp-go"]'); await p.waitForTimeout(400); await p.screenshot({ path: OUT + 'after-phone-import-loading.png' });
  ok(await until(async () => (await p.$$('.pvi')).length > 0, 30000), `recipe import -> preview in ${Date.now() - t0} ms`);
  let pv = await p.$$eval('.pvi .t', e => e.map(x => x.textContent)); console.log('  preview:', pv.join(' | '));
  ok(pv.length >= 8 && !pv.some(x => /^(tortilla )?chips/i.test(x)), 'recipe: ingredients extracted, "Chips" (already on list) skipped');
  await p.screenshot({ path: OUT + 'after-phone-import-preview.png' });
  await p.click('.pvi >> nth=-1'); const n1 = (await p.$$('.pvi.on')).length; await p.click('[data-a="imp-add"]');
  ok(await until(async () => (await names(p)).length === 1 + n1), `added ${n1} selected items (1 unticked)`);
  // 3) real text import #2 (Spanish WhatsApp message, dedupe vs "Sunscreen")
  await newList(p, 'Beach weekend', 'Sunscreen');
  await p.click('#importBtn'); await p.waitForSelector('#impT');
  await p.fill('#impT', '[10:42] Ana: Para la playa el sábado traigan protector solar, 3 toallas, la sombrilla, bocadillos para los niños, agua (2 garrafas) y la bocina 🔊 jaja');
  await p.click('[data-a="imp-go"]'); ok(await until(async () => (await p.$$('.pvi')).length > 0, 30000), 'WhatsApp (Spanish) import -> preview');
  pv = await p.$$eval('.pvi .t', e => e.map(x => x.textContent)); console.log('  preview:', pv.join(' | '));
  ok(pv.some(x => /toalla/i.test(x)), 'items kept in Spanish'); console.log('  note: cross-language dedupe of "protector solar" vs Sunscreen:', pv.some(x => /protector/i.test(x)) ? 'NOT deduped' : 'deduped');
  await p.screenshot({ path: OUT + 'after-phone-import-preview-es.png' });
  await p.click('[data-a="close"]');
  }}
  const [c, p] = SKIP ? await mk(390) : [cc, pp];
  // 4) real photo import #3
  await newList(p, 'Camping trip');
  await p.click('#importBtn'); await p.waitForSelector('#impT');
  await p.setInputFiles('#impFile', (process.env.TEST_IMAGE || (() => { throw new Error('Set TEST_IMAGE to a photo of a camping checklist'); })())); await until(async () => await p.isVisible('.thumb'));
  const sz = await p.evaluate(() => document.querySelector('.thumb img').src.length); console.log('  downscaled data URL chars:', sz);
  await p.screenshot({ path: OUT + 'after-phone-import-photo.png' });
  t0 = Date.now(); await p.click('[data-a="imp-go"]'); ok(await until(async () => (await p.$$('.pvi')).length > 0, 30000), `photo import -> preview in ${Date.now() - t0} ms`);
  pv = await p.$$eval('.pvi .t', e => e.map(x => x.textContent)); console.log('  preview:', pv.join(' | '));
  ok(pv.length >= 6 && pv.some(x => /sleeping/i.test(x)), 'photo: handwritten-style items read');
  await p.screenshot({ path: OUT + 'after-phone-import-photo-preview.png' });
  await p.click('[data-a="imp-add"]'); await until(async () => (await names(p)).length >= 6);
  // 5) real suggestions: 2 batches in one session
  await p.click('#suggestBtn'); ok(await until(async () => (await p.$$('.sgc:not(.sk)')).length === 4, 25000), 'suggest: 4 cards');
  let cs = await p.$$eval('.sgc:not(.sk) .t', e => e.map(x => x.textContent)); console.log('  cards:', cs.join(' | '));
  const lst = (await names(p)).map(x => x.toLowerCase()); ok(!cs.some(x => lst.includes(x.toLowerCase())), 'no suggestion already on the list');
  await p.screenshot({ path: OUT + 'after-phone-suggest.png' });
  const added = cs[0]; await p.click('.sgc:nth-child(1) [data-a="sg-add"]'); await until(async () => (await names(p)).includes(added));
  for (let i = 0; i < 6; i++) { await p.click('.sgc:not(.sk) [data-a="sg-x"] >> nth=0'); await p.waitForTimeout(200); }
  await until(async () => (await p.$$('.sgc:not(.sk)')).length === 4, 20000); await p.waitForTimeout(600);
  cs = await p.$$eval('.sgc:not(.sk) .t', e => e.map(x => x.textContent)); console.log('  cards after 2nd batch:', cs.join(' | '));
  await p.screenshot({ path: OUT + 'after-phone-suggest-2.png' });
  await p.click('[data-a="close"]');
  // 6) dark mode suggestions (3rd batch)
  await p.click('#themeBtnList'); await p.click('#themeBtnList'); // auto -> light -> dark
  await p.click('#suggestBtn'); await until(async () => (await p.$$('.sgc:not(.sk)')).length === 4, 25000); await p.waitForTimeout(400);
  await p.screenshot({ path: OUT + 'after-phone-suggest-dark.png' }); await p.click('[data-a="close"]');
  console.log('REAL OPENAI CALLS:', real);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
