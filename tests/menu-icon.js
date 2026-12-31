// ☰ change-category button on each item row (mocked AI, 0 OpenAI calls).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const API = (process.env.API_URL || process.env.API || 'http://localhost:3000');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 150)); } return false; };
const post = (path, body) => fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ noAi: true }, body)) }).then(r => r.json());
const getL = id => fetch(API + '/lists/' + id).then(r => r.json());
const LONG = 'Organic extra-virgin olive oil from the farmers market on Saturday morning';
(async () => {
  const l = await post('/lists', { title: 'Weekend groceries' }); console.log('CLEANUP', l.id);
  const r0 = await post('/lists/' + l.id + '/ops?c=seed-client-0001', { ops: [['Milk', 'Dairy & Eggs'], ['Bread', 'Bakery'], ['Apples', 'Produce'], [LONG, 'Pantry'], ['Eggs', 'Dairy & Eggs']].map(([t, c]) => ({ op: 'add', text: t, catName: c })) });
  const eggs = r0.list.items.find(i => i.text === 'Eggs'); await post('/lists/' + l.id + '/ops?c=seed-client-0001', { ops: [{ op: 'strike', id: eggs.id }] });
  const actBefore = (await (await fetch(API + '/lists/' + l.id + '/activity?c=x-observer-01')).json()).activity.map(a => a.text);
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  for (const [scheme, w] of [['dark', 375], ['light', 360], ['light', 375]]) {
    const c = await b.newContext({ viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme });
    await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
    await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }));
    await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); });
    const p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message));
    await p.goto(BASE + '?l=' + l.id); await until(async () => (await p.$$('#items .it')).length === 5);
    const tag = `${scheme} ${w}px`;
    const geo = await p.$$eval('#items .it', rows => rows.map(r => { const g = s => { const e = s === ':scope' ? r : r.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, h: b.height, w: b.width }; };
      return { nm: r.querySelector('.nm').textContent, s: r.classList.contains('s'), row: g(':scope'), tx: g('.tx'), cb: g('.cbtn'), del: g('.del'), nmH: r.querySelector('.nm').getBoundingClientRect().height, ov: r.scrollWidth > r.clientWidth + 1, aria: (r.querySelector('.cbtn') || {}).ariaLabel }; }));
    const open = geo.filter(x => !x.s), done = geo.filter(x => x.s);
    ok(open.every(x => x.cb && x.cb.r <= x.del.l + 1 && x.del.r <= x.row.r + 0.5 && Math.abs((x.cb.t + x.cb.h / 2) - (x.del.t + x.del.h / 2)) < 1), `${tag}: ☰ sits left of ✕ on every open row, ✕ stays at the edge`);
    ok(open.every(x => x.cb.w >= 36 && x.cb.h >= 36), `${tag}: ☰ tap target ${open[0].cb.w}x${open[0].cb.h}px`);
    ok(done.length === 1 && !done[0].cb, `${tag}: done (struck) rows have no ☰ (long-press doesn't apply there either)`);
    ok(geo.every(x => !x.ov && x.row.r <= w + 0.5), `${tag}: no row overflows`);
    const lg = geo.find(x => x.nm === LONG); ok(lg.nmH > 30 && lg.tx.w > 140, /* bell added 26 px per row (Nov 26) */ `${tag}: long name wraps (h ${lg.nmH | 0}px, text width ${lg.tx.w | 0}px)`);
    ok(open.find(x => x.nm === 'Milk').aria === 'Change category for Milk', `${tag}: aria-label "${open.find(x => x.nm === 'Milk').aria}"`);
    if (w === 360) { await c.close(); continue; }
    await p.screenshot({ path: OUT + `after-phone-${scheme}-menu-icon-rows.png` });
    // ☰ opens the same menu, no strike
    const target = scheme === 'light' ? 'Produce' : 'Bakery';
    await p.click('#items .it:has-text("Milk") .cbtn'); ok(await until(async () => (await p.textContent('#sheet h3')) === 'Edit “Milk”'), `${tag}: ☰ opens "Edit “Milk”" menu`);
    await p.waitForTimeout(600); await p.screenshot({ path: OUT + `after-phone-${scheme}-menu-icon-open.png` });
    ok(await p.$eval('#itN', e => e.value) === 'Milk' && await p.evaluate(() => document.activeElement.id !== 'itN'), `${tag}: name box prefilled "Milk", not auto-focused on touch`);
    const nbY = await p.$eval('#itN', e => e.getBoundingClientRect().top), crY = await p.$eval('#catRows', e => e.getBoundingClientRect().top); ok(nbY < crY, `${tag}: name box above the category choices`);
    ok(!(await p.$eval('#items .it:has-text("Milk")', e => e.classList.contains('s'))), `${tag}: ☰ did not strike the item`);
    await p.click(`#sheet .mrow:has-text("${target}")`);
    ok(await until(async () => { const L = await getL(l.id); const it = L.items.find(i => i.text === 'Milk'), cat = L.categories.find(c => c.name === target); return it.cat === cat.id && it.catLocked; }), `${tag}: choosing ${target} moves Milk (stored, locked)`);
    ok(await until(async () => p.evaluate(t => { const hs = [...document.querySelectorAll('#items > *')]; let curH = ''; for (const e of hs) { if (e.classList.contains('cath')) curH = e.querySelector('.cnm').textContent; if (e.classList.contains('it') && e.querySelector('.nm').textContent === 'Milk') return curH === t; } return false; }, target)), `${tag}: Milk now shown under ${target}`);
    // long-press still works
    const bx = await p.locator('#items .it:has-text("Bread") .tx').boundingBox(); await p.mouse.move(bx.x + 20, bx.y + bx.height / 2); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up();
    ok(await until(async () => (await p.textContent('#sheet h3')) === 'Edit “Bread”' && !(await p.$('#scrim.hidden'))), `${tag}: long-press still opens the menu`);
    await p.click('#sheet [data-a="close"]'); await p.waitForTimeout(300);
    ok(!(await p.$eval('#items .it:has-text("Bread")', e => e.classList.contains('s'))), `${tag}: long-press did not strike Bread`);
    // keyboard
    await p.focus('#items .it:has-text("Apples") .cbtn'); await p.keyboard.press('Enter');
    ok(await until(async () => (await p.textContent('#sheet h3')) === 'Edit “Apples”'), `${tag}: Enter on focused ☰ opens the menu`);
    await p.click('#sheet [data-a="close"]'); await p.waitForTimeout(300);
    const actNow = (await (await fetch(API + '/lists/' + l.id + '/activity?c=x-observer-01')).json()).activity.map(a => a.text);
    ok(JSON.stringify(actNow) === JSON.stringify(actBefore), `${tag}: category moves recorded no activity`);
    if (scheme === 'dark') { await c.close(); continue; }
    const nameOf = async id => (await getL(l.id)).items.find(i => i.id === id).text;
    const appId = (await getL(l.id)).items.find(i => i.text === 'Apples').id;
    // Enter saves (rename)
    await p.click('#items .it:has-text("Apples") .cbtn'); await p.waitForSelector('#itN'); await p.click('#itN'); await p.fill('#itN', '  Green   apples ');
    await p.waitForTimeout(300); await p.screenshot({ path: OUT + 'after-phone-light-menu-icon-rename.png' });
    await p.press('#itN', 'Enter');
    ok(await until(async () => (await nameOf(appId)) === 'Green apples') && await p.isHidden('#sheet h3').catch(() => true), 'Enter saves trimmed name "Green apples" and closes');
    ok(await until(async () => (await p.$$('#items .it:has-text("Green apples")')).length === 1), 'row shows the new name');
    ok(await until(async () => (await (await fetch(API + '/lists/' + l.id + '/activity?c=x-observer-01')).json()).activity.some(a => a.text === 'Someone renamed Apples to Green apples.')), 'activity: "Someone renamed Apples to Green apples."');
    ok(!(await p.$eval('#items .it:has-text("Green apples")', e => e.classList.contains('s'))), 'rename did not strike the item');
    // Undo restores
    await p.click('#undoBtn'); ok(await until(async () => (await nameOf(appId)) === 'Apples'), 'Undo restores "Apples"');
    // Escape cancels
    await p.click('#items .it:has-text("Apples") .cbtn'); await p.waitForSelector('#itN'); await p.click('#itN'); await p.fill('#itN', 'Zzz'); await p.press('#itN', 'Escape'); await p.waitForTimeout(800);
    ok((await nameOf(appId)) === 'Apples' && (await p.$$('#items .it:has-text("Zzz")')).length === 0, 'Escape cancels the edit');
    // empty ignored
    await p.click('#items .it:has-text("Apples") .cbtn'); await p.waitForSelector('#itN'); await p.click('#itN'); await p.fill('#itN', '   '); await p.press('#itN', 'Enter'); await p.waitForTimeout(800);
    ok((await nameOf(appId)) === 'Apples', 'empty name ignored');
    // blur saves, ✓ button saves
    await p.click('#items .it:has-text("Apples") .cbtn'); await p.waitForSelector('#itN'); await p.click('#itN'); await p.fill('#itN', 'Red apples'); await p.click('#itH');
    ok(await until(async () => (await nameOf(appId)) === 'Red apples'), 'blur saves "Red apples" (menu stays open)');
    await p.fill('#itN', 'Fuji apples'); await p.click('#sheet [data-a="rn"]');
    ok(await until(async () => (await nameOf(appId)) === 'Fuji apples') && await until(async () => !!(await p.$('#scrim.hidden'))), '✓ saves "Fuji apples" and closes');
    await c.close();
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
