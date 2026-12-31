// Activity bell: two browsers (two anonymous client ids). 0 OpenAI calls (categorize mocked, /ops noAi).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/';
const API = process.env.API || (process.env.API_URL || process.env.API || 'http://localhost:3000');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 250)); } return false; };
const post = (path, body) => fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const SHOTS = __dirname + '/redesign/';
(async () => {
  const l = await post('/lists', { title: 'zz Activity test', emoji: '🛒' }); const id = l.id; console.log('CLEANUP', id);
  await post('/lists/' + id + '/ops?c=setup-client-0001', { noAi: true, ops: ['lkj', 'def', 'ert'].map(t => ({ op: 'add', text: t })) });
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const mk = async (scheme) => { const c = await b.newContext({ viewport: { width: 375, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme });
    await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }));
    await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); });
    await c.addInitScript(() => { try { localStorage.setItem('_bktest', '1'); } catch (e) {} });
    const p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('dialog', d => d.accept());
    await p.goto(BASE + '?l=' + id); await p.waitForSelector('#items .it'); return p; };
  const A = await mk('light'), B = await mk('dark');
  const cid = p => p.evaluate(() => localStorage.getItem('tl_cid'));
  const ca = await cid(A), cb = await cid(B);
  ok(ca && cb && ca !== cb && /^[A-Za-z0-9-]{8,40}$/.test(ca), 'each browser has its own anonymous client id');
  ok(await A.evaluate(() => /(?:^|; )tl_cid=/.test(document.cookie)), 'client id also stored in tl_cid cookie');
  const badge = p => p.$eval('#bellBd', e => e.classList.contains('hidden') ? '' : e.textContent);
  const entries = p => p.$$eval('#acts .act', e => e.map(x => x.firstElementChild.nextElementSibling.firstChild.textContent));
  // both see the setup client's entry as unread (new to them)
  ok(await until(async () => (await badge(B)) === '1'), 'B badge shows 1 (setup client added lkj, def, ert)');
  // B opens and clears
  await B.click('#bellBtn'); await B.waitForSelector('#acts .act');
  ok((await entries(B))[0] === 'Someone added lkj, def, ert.', 'B sees: ' + (await entries(B))[0]);
  await B.click('[data-a="close"]'); ok((await badge(B)) === '', 'B badge cleared after opening');
  // A acts: add pqr, delete lkj + def, check ert
  await A.fill('#addInput', 'pqr'); await A.press('#addInput', 'Enter'); await until(async () => (await A.$$('#items .it:has-text("pqr")')).length);
  await A.click('#items .it:has-text("lkj") .del'); await A.waitForTimeout(400);
  await A.click('#items .it:has-text("def") .del'); await A.waitForTimeout(400);
  await A.click('#items .it:has-text("ert") .ck'); await A.waitForTimeout(800);
  ok(await until(async () => (await badge(B)) === '1'), 'B badge reappears (1 new) via the normal 3 s poll');
  await B.screenshot({ path: SHOTS + 'after-phone-dark-activity-bell.png' });
  await B.click('#bellBtn'); await B.waitForSelector('#acts .act');
  let eb = await entries(B);
  ok(eb[0] === 'Someone added Pqr, removed lkj, def and checked ert.', 'B sentence: ' + eb[0]);
  ok(await B.$$eval('#acts .act.nw', e => e.length) === 1, 'only the new entry is highlighted');
  ok(/just now|min ago/.test(await B.$eval('#acts .act small', e => e.textContent)), 'relative time shown');
  await B.waitForTimeout(700); await B.screenshot({ path: SHOTS + 'after-phone-dark-activity-open.png' });
  await B.click('[data-a="close"]'); ok((await badge(B)) === '', 'B badge cleared again');
  // A never sees its own actions
  await A.click('#bellBtn'); await A.waitForSelector('#acts .act');
  const ea = await entries(A);
  ok(ea.length === 1 && ea[0] === 'Someone added lkj, def, ert.' && !ea.some(t => /pqr/i.test(t)), 'A sees only others: ' + JSON.stringify(ea));
  await A.click('[data-a="close"]');
  // coalescing + netting: within 5 min A adds milk, adds+removes tmpx, checks+unchecks pqr -> same entry, no tmpx, no pqr check
  await A.fill('#addInput', 'milk'); await A.press('#addInput', 'Enter'); await A.waitForTimeout(600);
  await A.fill('#addInput', 'tmpx'); await A.press('#addInput', 'Enter'); await until(async () => (await A.$$('#items .it:has-text("tmpx")')).length);
  await A.click('#items .it:has-text("tmpx") .del'); await A.waitForTimeout(500);
  await A.click('#items .it:has-text("pqr") .ck'); await A.waitForTimeout(500); await A.click('#items .it:has-text("pqr") .ck'); await A.waitForTimeout(800);
  ok(await until(async () => (await badge(B)) === '1'), 'B badge 1 (coalesced into the same entry, not 2)');
  const act = await (await fetch(API + '/lists/' + id + '/activity?c=' + cb)).json();
  ok(act.activity.length === 2, 'server has 2 entries for B (setup + A coalesced): ' + act.activity.length);
  ok(act.activity[0].text === 'Someone added Pqr, Milk, removed lkj, def and checked ert.', 'coalesced+netted: ' + act.activity[0].text);
  const own = await (await fetch(API + '/lists/' + id + '/activity?c=' + ca)).json();
  ok(own.activity.every(a => !/pqr|milk/i.test(a.text)), 'API excludes the caller\'s own entries');
  // truncation
  await post('/lists/' + id + '/ops?c=setup-client-0002', { noAi: true, ops: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'].map(t => ({ op: 'add', text: t })) });
  const tr = await (await fetch(API + '/lists/' + id + '/activity?c=' + cb)).json();
  ok(tr.activity[0].text === 'Someone added a1, a2, a3 and 4 more.', 'truncation: ' + tr.activity[0].text);
  // light screenshots (A) + empty state on a fresh list
  ok(await until(async () => (await badge(A)) === '1'), 'A badge for the setup-2 entry');
  await A.screenshot({ path: SHOTS + 'after-phone-light-activity-bell.png' });
  await A.click('#bellBtn'); await A.waitForSelector('#acts .act'); await A.waitForTimeout(700); await A.screenshot({ path: SHOTS + 'after-phone-light-activity-open.png' }); await A.click('[data-a="close"]');
  // layout at 375: top bar one row, bell inside viewport, action pills on one line
  const top = await A.$$eval('#list .top > button', e => e.map(x => { const r = x.getBoundingClientRect(); return [r.top | 0, r.right | 0]; }));
  ok(top.every(t => Math.abs(t[0] - top[0][0]) < 3 || t[1] === 0) && Math.max(...top.map(t => t[1])) <= 375, 'top bar one row within 375px: ' + JSON.stringify(top));
  const chips = await A.$$eval('.chips > *:not(.hidden)', e => e.map(x => x.getBoundingClientRect().top | 0));
  ok(new Set(chips).size === 1, 'action pills still on one line: ' + JSON.stringify(chips));
  const l2 = await post('/lists', { title: 'zz Activity empty', emoji: '' }); console.log('CLEANUP', l2.id);
  await B.goto(BASE + '?l=' + l2.id); await B.waitForSelector('#addInput'); await B.waitForTimeout(800);
  ok((await badge(B)) === '', 'no badge on a list with no activity');
  await B.click('#bellBtn'); await B.waitForSelector('.actempty'); ok((await B.textContent('.actempty')).includes('No activity from others yet'), 'empty state text');
  await B.waitForTimeout(700); await B.screenshot({ path: SHOTS + 'after-phone-dark-activity-empty.png' });
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
