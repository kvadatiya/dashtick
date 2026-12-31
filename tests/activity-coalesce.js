// Activity coalescing under real use: circle taps with gaps, a reload, concurrent requests, old pages without ?c=,
// and already-split stored entries (read-side merge). 0 OpenAI calls. ~1 min.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const { execFileSync } = require('child_process');
const BASE = process.env.BASE || 'http://localhost:8000/';
const API = (process.env.API_URL || process.env.API || 'http://localhost:3000');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 200)); } return false; };
const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const post = (path, body, hdr) => fetch(API + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr || {}), body: JSON.stringify(Object.assign({ noAi: true }, body)) }).then(r => r.json());
const acts = async (id, c) => (await (await fetch(API + '/lists/' + id + '/activity?c=' + c)).json()).activity;
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const names = ['Sunscreen', 'Hats', 'Towels', 'Snorkels', 'Flip flops', 'Water', 'Snacks', 'Maps', 'Cash', 'Charger'];
  const l = await post('/lists', { title: 'Beach day test' }); const id = l.id; console.log('CLEANUP', id);
  const seed = await post('/lists/' + id + '/ops?c=seed-client-0001', { ops: names.map(t => ({ op: 'add', text: t, catName: 'Beach' })) });
  const idOf = t => seed.list.items.find(i => i.text === t).id;
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const mk = async (o) => { const c = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, o));
    await c.addInitScript(() => localStorage.setItem('_bktest', '1'));
    await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }));
    const p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message)); await p.goto(BASE + '?l=' + id); await until(async () => (await p.$$('#items .it')).length === 10); return p; };
  const wife = await mk({ userAgent: UA_IOS }), viewer = await mk({});
  const vcid = await viewer.evaluate(() => localStorage.getItem('tl_cid')), wcid = await wife.evaluate(() => localStorage.getItem('tl_cid'));
  const tap = async t => { await wife.click(`#items .it:has-text("${t}") .ck`); await until(async () => wife.$eval(`#items .it:has-text("${t}")`, e => e.classList.contains('s'))); };
  // quick taps, then gaps of ~12 s and ~25 s with a reload in between
  await tap('Sunscreen'); await tap('Hats'); await sleep(12000); await tap('Towels');
  await wife.reload(); await until(async () => (await wife.$$('#items .it')).length === 10);
  ok((await wife.evaluate(() => localStorage.getItem('tl_cid'))) === wcid, 'client id survives a reload');
  await sleep(25000); await tap('Snorkels');
  // concurrent requests from the same client
  await Promise.all(['Flip flops', 'Water', 'Snacks'].map(t => post('/lists/' + id + '/ops?c=' + wcid, { ops: [{ op: 'strike', id: idOf(t) }] })));
  let a = await acts(id, vcid);
  const wifeEntries = a.filter(e => /checked/.test(e.text));
  ok(wifeEntries.length === 1, `one entry for 7 checks over ~45 s + reload + 3 concurrent: ${JSON.stringify(wifeEntries.map(e => e.text))}`);
  ok(/^Someone checked .* and 4 more\.$/.test(wifeEntries[0] && wifeEntries[0].text || ''), 'sentence: ' + (wifeEntries[0] || {}).text);
  ok((await acts(id, wcid)).every(e => !/checked/.test(e.text)), 'she still never sees her own checks');
  // viewer UI: bell shows 2 unread (seed + her one entry), popover lists one "checked" line
  await viewer.reload(); await until(async () => (await viewer.$$('#items .it')).length === 10);
  ok(await until(async () => (await viewer.$eval('#bellBd', e => e.classList.contains('hidden') ? '' : e.textContent)) === '2'), 'viewer badge 2 (seed add + her checks), not 8');
  await viewer.click('#bellBtn'); await viewer.waitForSelector('#acts .act');
  ok((await viewer.$$eval('#acts .act', e => e.filter(x => /checked/.test(x.textContent)).length)) === 1, 'viewer popover: one "checked" line');
  // old cached page (no ?c=): 3 sequential + 2 concurrent requests from the same browser -> one entry
  const H = { 'User-Agent': UA_IOS + ' old-tab' };
  for (const t of ['Maps', 'Cash']) await post('/lists/' + id + '/ops', { ops: [{ op: 'strike', id: idOf(t) }] }, H);
  await Promise.all([post('/lists/' + id + '/ops', { ops: [{ op: 'unstrike', id: idOf('Maps') }] }, H), post('/lists/' + id + '/ops', { ops: [{ op: 'strike', id: idOf('Charger') }] }, H)]);
  a = await acts(id, vcid); const anon = a.filter(e => /Cash|Charger/.test(e.text));
  ok(anon.length === 1 && anon[0].text === 'Someone checked Cash, Charger.', 'old page without client id still coalesces (and nets out Maps): ' + JSON.stringify(anon.map(e => e.text)));
  // read-side merge of entries stored split (what her phone produced before this fix)
  const now = Date.now(), ent = (k, t, n) => ({ M: { id: { S: 'x' + k }, c: { S: '?' }, t: { N: String(t) }, u: { N: String(t) }, k: { L: [{ S: n }] } } });
  execFileSync('aws', ['dynamodb', 'update-item', '--region', process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1', '--table-name', process.env.LISTS_TABLE || 'dashtick-lists', '--key', JSON.stringify({ id: { S: id } }), '--update-expression', 'SET act = list_append(act, :e)',
    '--expression-attribute-values', JSON.stringify({ ':e': { L: [ent(1, now - 200000, 'Old A'), ent(2, now - 150000, 'Old B'), ent(3, now - 60000, 'Old C')] } })], { env: Object.assign({}, process.env, { PATH: process.env.HOME + '/bin:' + process.env.PATH, AWS_PAGER: '' }) });
  a = await acts(id, vcid); const old = a.filter(e => /Old/.test(e.text));
  ok(old.length === 1 && old[0].text === 'Someone checked Old A, Old B, Old C.', 'already-split stored entries display as one: ' + JSON.stringify(old.map(e => e.text)));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
