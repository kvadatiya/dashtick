// AI categories. Default: /categorize mocked (0 OpenAI calls). REAL=1: real calls (grocery growth past 5 + trip organize), max 4.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', REAL = process.env.REAL === '1', OUT = __dirname + '/redesign/';
const API = (process.env.API_URL || process.env.API || 'http://localhost:3000');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 200)); } return false; };
const post = (path, body, ai) => fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign(ai ? {} : { noAi: true }, body)) }).then(r => r.json());
const { execSync } = require('child_process');
const allCat = (l) => { const ids = new Set((l.categories || []).map(c => c.id)); return (l.items || []).every(i => ids.has(i.cat)); };
const getL = (id) => fetch(API + '/lists/' + id).then(r => r.json());
const MAP = { Dairy: /milk|cheese|yogurt|butter|egg/i, Produce: /apple|banana|spinach|tomato|onion/i, Bakery: /bread|bagel/i, Pantry: /rice|pasta|beans|oil/i, Frozen: /frozen|ice cream|peas/i };
const rid = () => 'c' + Math.random().toString(36).slice(2, 7).replace(/[^a-z0-9]/g, 'x').padEnd(5, 'x');
async function mockCategorize(id) { // emulate the server: assign uncategorized items with existing/new categories via /ops (no OpenAI)
  const l = await getL(id); const cats = l.categories || []; const ops = []; const byName = {}; cats.forEach(c => byName[c.name.toLowerCase()] = c.id);
  for (const it of l.items) { if (it.struck || it.catLocked || (cats.some(c => c.id === it.cat) && !it.catFb)) continue;
    const n = Object.keys(MAP).find(k => MAP[k].test(it.text)) || 'Pantry'; let cid = byName[n.toLowerCase()];
    if (!cid) { cid = rid(); byName[n.toLowerCase()] = cid; ops.push({ op: 'catcreate', cat: cid, name: n }); }
    ops.push({ op: 'setcat', id: it.id, cat: cid }); }
  const r = ops.length ? await post('/lists/' + id + '/ops', { ops }) : { list: l }; return { list: r.list, assigned: ops.length };
}
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  let mode = 'ok', real = 0, calls = [];
  await p.route(/.*\/lists\/[A-Za-z0-9]{12}\/categorize$/, async (route) => {
    const id = route.request().url().split('/').slice(-2)[0]; calls.push(JSON.parse(route.request().postData() || '{}'));
    if (REAL) { real++; if (real > 2) return route.abort(); return route.continue(); }
    if (mode === 'err') return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' });
    const mr = await mockCategorize(id); if (process.env.DBG) console.log("MOCK", JSON.stringify(mr).slice(0, 400)); return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mr) });
  });
  const heads = () => p.$$eval('#items .cath', e => e.map(x => x.querySelector('.cnm').textContent + ':' + x.querySelector('.cn').textContent));
  const names = () => p.$$eval('#items .it .nm', e => e.map(x => x.textContent));
  const addTyped = async (t) => { await p.fill('#addInput', t); await p.press('#addInput', 'Enter'); };
  const ids = [];

  if (REAL) {
    // 1) typed add -> synchronous categorize inside /ops (1 real call)
    await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => r.continue());
    const g = await post('/lists', { title: 'Groceries', emoji: '🛒' }); ids.push(g.id); console.log('LISTID', g.id);
    await p.goto(BASE + '?l=' + g.id); await until(async () => (await p.textContent('#items')).includes('Empty list'));
    const t0 = Date.now(); await addTyped('Milk, Eggs, Bananas, Spinach, Sourdough bread, Chicken breast');
    ok(await until(async () => (await names()).length === 6, 1500), `typed items appear instantly (optimistic, ${Date.now() - t0} ms)`);
    ok(await until(async () => (await heads()).length >= 3, 20000), 'stored with AI categories on write: ' + (await heads()).join(' | '));
    const G = await getL(g.id); ok(allCat(G) && !G.items.some(i => i.catFb), 'every stored item has a real AI category (no fallback)');
    // 2) legacy-like list (items in fallback "Other", catFb) auto-organizes on open (1 real call)
    const t = await post('/lists', { title: 'Hawaii trip', emoji: '✈️' }); ids.push(t.id); console.log('LISTID', t.id);
    await post('/lists/' + t.id + '/ops', { ops: ['Passport', 'Swimsuit', 'Sunscreen', 'Phone charger', 'Flip flops', 'Toothbrush', 'Boarding pass', 'Hat', 'Headphones', 'Shorts'].map(x => ({ op: 'add', text: x })) });
    const T0 = await getL(t.id); ok(allCat(T0) && T0.items.every(i => i.catFb), 'AI skipped -> stored in real fallback "Other" (catFb)');
    await p.goto(BASE + '?l=' + t.id); ok(await until(async () => (await heads()).length >= 2, 30000), 'auto-organized on open, no button: ' + (await heads()).join(' | '));
    ok((await p.$$('#orgzBtn')).length === 0, 'no "Organize into categories" button');
    const T = await getL(t.id); T.categories.forEach(c => console.log('   ', c.name, '=>', T.items.filter(i => i.cat === c.id).map(i => i.text).join(', ')));
    ok(T.categories.length <= 5 && allCat(T) && !T.items.some(i => i.catFb), 'trip: <=5 categories, all placed, fallback cleared');
    console.log('REAL OPENAI CALLS (categorize via page):', real, '+ 1 sync in /ops'); console.log('CLEANUP', ids.join(' '));
    await b.close(); return;
  }

  // ---------- mocked ----------
  const l = await post('/lists', { title: 'Groceries (cat mock)', emoji: '🛒' }); ids.push(l.id); console.log('LISTID', l.id);
  let r0 = await post('/lists/' + l.id + '/ops', { ops: ['Milk', 'Apples', 'Bread', 'Rice', 'Spinach'].map(x => ({ op: 'add', text: x })) });
  ok(allCat(r0.list) && r0.list.categories.map(c => c.name).join() === 'Other' && r0.list.items.every(i => i.catFb), 'AI unavailable -> items still stored with a real "Other" category');
  calls = []; await p.goto(BASE + '?l=' + l.id); await until(async () => (await names()).length === 5);
  ok((await p.$$('#orgzBtn')).length === 0, 'no "Organize into categories" button in the page');
  ok(await until(async () => (await heads()).length === 4, 9000), 'auto-organized on open (background, no prompt): ' + (await heads()).join(' | '));
  ok(calls.length === 1 && calls[0].auto === true, `exactly one auto categorize call on open (calls=${calls.length}, auto=${calls[0] && calls[0].auto})`);
  ok((await heads()).includes('Produce:2'), 'section header shows count (Produce:2)');
  const order = (await getL(l.id)).categories.map(x => x.name); ok((await heads()).map(h => h.split(':')[0]).join() === order.join(), 'sections follow category order; empty "Other" pruned');
  await p.waitForTimeout(2500); ok(calls.length === 1, 'no repeat calls while polling the organized list');
  // typed add: instant (optimistic), stored with a category, no client categorize call afterwards
  await p.evaluate(() => { window.__land = 0; new MutationObserver(() => { if (document.querySelector('#items .it.land')) window.__land++; }).observe(document.getElementById('items'), { childList: true, subtree: true }); });
  calls = []; let slowOps = true;
  await p.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, async r => { if (slowOps) await new Promise(x => setTimeout(x, 900)); const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); });
  await addTyped('Cheese'); ok(await until(async () => (await names()).includes('Cheese'), 400), 'typed item appears instantly (before the server answers)');
  ok(await until(async () => allCat(await getL(l.id)) && (await getL(l.id)).items.some(i => i.text === 'Cheese'), 6000), 'stored record carries a category');
  await p.waitForTimeout(2000); ok(calls.length === 0, 'no extra categorize call after an add (server categorized it)');
  ok(await p.evaluate(() => window.__land > 0), 'landing animation when the stored item takes its section');
  slowOps = false;
  // move Cheese into Dairy for the following checks (it went to fallback because the AI was skipped)
  const L1 = await getL(l.id); const dairy = L1.categories.find(c => c.name === 'Dairy');
  await post('/lists/' + l.id + '/ops', { ops: [{ op: 'setcat', id: L1.items.find(i => i.text === 'Cheese').id, cat: dairy.id }] }); await p.reload(); await until(async () => (await heads()).includes('Dairy:2'));
  // server-side dedupe guard: an auto run within 60 s of the last categorize is skipped (no AI)
  await post('/lists/' + l.id + '/ops', { ops: [{ op: 'add', text: 'Guard test item' }] });
  execSync(`aws dynamodb update-item --region ${process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1'} --table-name ${process.env.LISTS_TABLE || 'dashtick-lists'} --key '{"id":{"S":"${l.id}"}}' --update-expression 'SET autoOrgAt = :n' --expression-attribute-values '{":n":{"N":"${Date.now()}"}}'`, { env: Object.assign({}, process.env, { PATH: process.env.HOME + '/bin:' + process.env.PATH, AWS_PAGER: '' }) });
  const gr = await post('/lists/' + l.id + '/categorize', { auto: true }, true);
  ok(gr.skipped === true && gr.assigned === 0, 'server skips auto-organize if one ran on this list <60 s ago (other viewers)');
  await post('/lists/' + l.id + '/ops', { ops: [{ op: 'delete', id: (await getL(l.id)).items.find(i => i.text === 'Guard test item').id }] }); await p.reload(); await until(async () => (await heads()).length > 0);
  // rename category by tapping its header (no keyboard on touch)
  await p.click('#items .cath:has-text("Dairy")'); await until(() => p.isVisible('#catT'));
  ok(await p.evaluate(() => document.activeElement.id !== 'catT'), 'category rename sheet does not auto-open keyboard on touch');
  await p.fill('#catT', 'Dairy & Eggs'); await p.click('[data-a="save"]');
  ok(await until(async () => (await heads()).includes('Dairy & Eggs:2')), 'category renamed: ' + (await heads()).join(' | '));
  // long-press -> picker -> manual move (locked)
  const bread = await p.$('#items .it:has-text("Bread") .tx'); const bb = await bread.boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + 10); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up();
  ok(await until(() => p.isVisible('#catRows')), 'long-press opens category picker');
  ok(!(await getL(l.id)).items.find(i => i.text === 'Bread').struck, 'long-press did not toggle the item');
  await p.click('#catRows button:has-text("Pantry")');
  ok(await until(async () => (await heads()).includes('Pantry:2')), 'Bread moved to Pantry: ' + (await heads()).join(' | '));
  ok(await until(async () => (await getL(l.id)).items.find(i => i.text === 'Bread').catLocked === true), 'manual move sets catLocked (AI won’t move it)');
  ok(!(await heads()).some(h => h.startsWith('Bakery')), 'empty category hidden');
  // new category via picker
  const sp = await p.$('#items .it:has-text("Spinach") .tx'); await sp.click({ button: 'right' }).catch(() => {});
  await p.dispatchEvent('#items .it:has-text("Spinach")', 'contextmenu'); await until(() => p.isVisible('#catRows'));
  await p.click('[data-a="new"]'); await p.fill('#catN', 'Salad stuff'); await p.click('[data-a="mk"]');
  ok(await until(async () => (await heads()).includes('Salad stuff:1')), 'new category from picker: ' + (await heads()).join(' | '));
  // done stays at bottom, outside categories
  await p.click('#items .it:has-text("Apples") .ck'); await p.waitForTimeout(300);
  ok(await p.$eval('#items', e => { const d = e.querySelector('.divider'); return d && [...e.querySelectorAll('.cath')].every(h => h.compareDocumentPosition(d) & 4); }), 'Done section is below all category sections');
  // delete + Undo keeps category
  const ch = (await getL(l.id)).items.find(i => i.text === 'Cheese'); await p.click('#items .it:has-text("Cheese") .del'); await p.waitForTimeout(500);
  await p.click('#undoBtn'); ok(await until(async () => ((await getL(l.id)).items.find(i => i.text === 'Cheese') || {}).cat === ch.cat), 'Undo of delete restores category');
  await p.screenshot({ path: OUT + 'after-phone-categories.png' });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.evaluate(() => { try { localStorage.setItem('tl_theme', 'auto'); document.cookie = 'tl_theme=auto;path=/'; } catch (e) {} });
  await p.reload(); await until(async () => (await heads()).length > 0); await p.waitForTimeout(400); await p.screenshot({ path: OUT + 'after-phone-categories-dark.png' }); await p.emulateMedia({ colorScheme: 'light' });
  // one-line action row still
  for (const w of [360, 390]) { await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(150);
    const tops = await p.$$eval('#delAllBtn,#dedupeBtn,#copyBtn', e => e.filter(x => x.offsetParent).map(x => Math.round(x.getBoundingClientRect().top)));
    ok(new Set(tops).size === 1, `${w}px: action row still one line`); }
  // AI failure on open is silent; items keep their fallback category
  await post('/lists/' + l.id + '/ops', { ops: [{ op: 'add', text: 'Mystery item' }] });
  mode = 'err'; calls = []; await p.reload(); await until(async () => (await names()).includes('Mystery item')); await p.waitForTimeout(2500);
  ok(calls.length === 1 && !(await p.$eval('#toast', e => !e.classList.contains('hidden') && e.textContent.includes('⚠️'))), 'auto-organize failure is silent (no error toast)');
  ok(allCat(await getL(l.id)) && (await heads()).some(h => h.startsWith('Other')), 'failed item stays in the real "Other" category');
  mode = 'ok'; calls = []; await p.reload(); ok(await until(async () => !(await getL(l.id)).items.some(i => i.catFb && !i.struck), 8000) && calls.length === 1, 'next open retries and sorts it');
  // server rules via API
  const L = await getL(l.id);
  let r = await post('/lists/' + l.id + '/ops', { ops: [1, 2, 3, 4].map(k => ({ op: 'add', text: 'Extra' + k, catName: 'New cat ' + k })) });
  ok(r.list.categories.length <= 5, `server caps categories at 5 (have ${r.list.categories.length})`);
  r = await post('/lists/' + l.id + '/ops', { ops: [{ op: 'catrename', cat: L.categories[0].id, name: '<img src=x>Fresh <b>stuff</b> with a very very long name' }] });
  const nn = r.list.categories[0].name; ok(!/[<>]/.test(nn) && nn.length <= 24, 'category names sanitized & <=24 chars: ' + nn);
  r = await post('/lists/' + l.id + '/ops', { ops: [{ op: 'setcat', id: L.items[0].id, cat: 'cZZZZZ' }] }); ok(r.list.items[0].cat === L.items[0].cat, 'setcat to unknown category ignored');
  const cp = await post('/lists/' + l.id + '/copy', {}); ids.push(cp.id);
  ok(cp.categories.length > 0 && cp.items.every(i => !i.cat || cp.categories.some(c => c.id === i.cat)), `copy keeps categories (${cp.categories.map(c => c.name).join(', ')})`);
  r = await post('/lists/' + l.id + '/ops', { ops: [{ op: 'deleteAll' }] }); ok(r.list.categories.length === 0, 'Delete all clears categories');
  // invariant across every response we saw
  ok(allCat(cp) && allCat(await getL(l.id)), 'invariant: every stored item has a category (original + copy)');
  console.log('CLEANUP', ids.join(' ')); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
