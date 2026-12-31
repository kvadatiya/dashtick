// Remove duplicates. MOCK=1 (default): AI endpoint mocked (0 OpenAI calls). REAL=1: one real /dedupe call + screenshot.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', REAL = process.env.REAL === '1', OUT = __dirname + '/redesign/';
const API = (process.env.API_URL || process.env.API || 'http://localhost:3000');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 200)); } return false; };
const post = (path, body) => fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(/\/ops(\?|$)/.test(path) ? Object.assign({ noAi: true }, body) : body) }).then(r => r.json());
const getL = (id) => fetch(API + '/lists/' + id).then(r => r.json());
// Build a list with near/exact duplicates. Server merges normalized dups on add, so add temp names then rename via update.
async function seed(title) {
  const l = await post('/lists', { title, emoji: '🧳' }); console.log('LISTID', l.id);
  const want = [['Sunscreen', ''], ['Sun cream', ''], ['Tomato', ''], ['Tomatoes', '2'], ['Whole milk', ''], ['Oat milk', ''], ['AA batteries', ''], ['AAA batteries', ''], ['Bread', ''], ['Bread', '']];
  await post('/lists/' + l.id + '/ops', { ops: want.map((w, k) => ({ op: 'add', text: 'tmp' + k, qty: w[1] })) });
  const items = (await getL(l.id)).items; const ops = items.map((it, k) => ({ op: 'update', id: it.id, text: want[+it.text.slice(3)][0] }));
  ops.push({ op: 'strike', id: items.find(i => i.text === 'tmp1').id }); // Sun cream is done
  await post('/lists/' + l.id + '/ops', { ops }); return l.id;
}
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' })); await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); }); /* no real AI categorize calls in this test */
  await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  let mode = 'ok', real = 0;
  await p.route(/.*\/lists\/[A-Za-z0-9]{12}\/dedupe$/, async (route) => {
    if (REAL) { real++; if (real > 2) return route.abort(); return route.continue(); }
    if (mode === 'err') return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Something went wrong."}' });
    if (mode === 'none') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"groups":[]}' });
    const id = route.request().url().split('/').slice(-2)[0]; const its = (await getL(id)).items; const f = t => its.find(i => i.text === t).id;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ groups: [{ keep: f('Sunscreen'), remove: [f('Sun cream')], text: '', qty: '' }, { keep: f('Tomatoes'), remove: [f('Tomato')], text: '', qty: '3' }] }) });
  });
  const names = () => p.$$eval('#items .it .nm', e => e.map(x => x.textContent));
  const id = await seed(REAL ? 'Beach trip (dedupe test)' : 'Dedupe mock');
  const before = (await getL(id)).items.map(i => i.id + (i.struck ? 's' : '')).sort().join(',');
  await p.goto(BASE + '?l=' + id); await until(async () => (await names()).length === 10);
  // button placement: immediately before Delete all
  ok(await p.$eval('#dedupeBtn', e => e.nextElementSibling && e.nextElementSibling.id === 'delAllBtn') && await p.isVisible('#dedupeBtn'), 'Remove duplicates sits right before Delete all');
  await p.click('#dedupeBtn'); await until(async () => (await p.$$('.dg')).length > 0, 30000);
  const groups = await p.$$eval('.dg', e => e.map(x => x.querySelector('.kp').textContent.replace('Keep', '') + ' <= ' + x.querySelector('.rm').textContent.replace('Remove: ', '')));
  console.log('  groups:', groups.join(' || '));
  const g = groups.join(' || ');
  ok(/Sunscreen.*<=.*Sun cream|Sun cream.*<=.*Sunscreen/.test(g), 'sunscreen ~ sun cream grouped');
  ok(/Tomato/.test(g) && groups.some(x => /Tomato/.test(x) && /<=.*Tomato/.test(x)), 'tomato ~ tomatoes grouped');
  ok(groups.some(x => /^Bread.*<= Bread/.test(x)), 'exact duplicate Bread grouped');
  ok(!groups.some(x => /Whole milk/.test(x) && /Oat milk/.test(x)), 'whole milk vs oat milk NOT merged');
  ok(!groups.some(x => /AA batteries/.test(x) && /AAA batteries/.test(x)), 'AA vs AAA batteries NOT merged');
  ok(groups.some(x => /^Sunscreen/.test(x)), 'keeps the open item (Sunscreen) over the done one (Sun cream)');
  ok((await p.$$('.dg.on')).length === groups.length, 'all groups checked by default');
  for (const w of [360, 390]) { await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(150);
    const m = await p.$eval('[data-a="dd-go"]', e => ({ h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).lineHeight) || 23, sw: e.scrollWidth, cw: e.clientWidth, t: e.textContent }));
    ok(m.sw <= m.cw && m.h < 2 * m.lh + 10 && m.h < 60, `${w}px: "${m.t}" fits on one line (h ${m.h.toFixed(0)}px, text ${m.sw}/${m.cw}px)`); }
  if (process.env.SHOT === '1' || REAL) { await p.waitForTimeout(900); await p.screenshot({ path: OUT + 'after-phone-dedupe.png' }); }
  const nAll = groups.reduce((a, x) => a + x.split('<=')[1].split(',').length, 0);
  ok((await p.textContent('[data-a="dd-go"]')).includes(`Remove ${nAll} duplicate`), `button says Remove ${nAll} duplicates`);
  await p.click('[data-a="dd-go"]');
  ok(await until(async () => (await names()).length === 10 - nAll), `duplicates deleted (${10 - nAll} left): ` + (await names()).join('|'));
  const nm = await names(); ok(nm.includes('Sunscreen') && !nm.includes('Sun cream') && nm.filter(x => x === 'Bread').length === 1 && nm.includes('Whole milk') && nm.includes('Oat milk'), 'kept items intact');
  if (!REAL) ok(await p.$eval('#items .it:has-text("Tomatoes") .q', e => e.textContent === '3'), 'merged quantity applied to kept item (3)');
  await p.click('#undoBtn'); await until(async () => (await names()).length === 10);
  const after = (await getL(id)).items.map(i => i.id + (i.struck ? 's' : '')).sort().join(',');
  ok(after === before, 'one Undo restores everything with original ids and done state');
  if (!REAL) ok(((await getL(id)).items.find(i => i.text === 'Tomatoes') || {}).qty === '2', 'Undo restores original qty');
  if (!REAL) {
    mode = 'err'; await p.click('#dedupeBtn'); await until(async () => (await p.$$('.dg')).length > 0);
    const g2 = await p.$$eval('.dg .kp', e => e.map(x => x.textContent)); ok(g2.length === 2 && g2.some(x => /Bread/.test(x)) && g2.some(x => /Tomato/.test(x)) && (await p.textContent('.hint')).includes('exact matches only'), 'AI failure -> exact/normalized matches still found locally: ' + g2.join(','));
    await p.click('.shx');
    await post('/lists/' + id + '/ops', { ops: [{ op: 'delete', id: (await getL(id)).items.filter(i => i.text === 'Bread')[1].id }, { op: 'delete', id: (await getL(id)).items.find(i => i.text === 'Tomato').id }] }); await p.reload(); await until(async () => (await names()).length === 8);
    mode = 'none'; await p.click('#dedupeBtn'); ok(await until(async () => (await p.textContent('#sheet')).includes('No duplicates found')), '"No duplicates found" state'); await p.click('[data-a="close"]');
    await post('/lists/' + id + '/ops', { ops: [{ op: 'deleteAll' }] }); await p.reload(); await until(async () => (await p.textContent('#items')).includes('Empty list'));
    await p.fill('#addInput', 'Only one'); await p.press('#addInput', 'Enter'); await until(async () => (await names()).length === 1);
    ok(!(await p.isVisible('#dedupeBtn')), 'hidden with fewer than 2 items');
  }
  if (REAL) console.log('REAL OPENAI CALLS:', real);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
