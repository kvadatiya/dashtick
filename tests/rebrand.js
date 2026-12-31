// DashTick rebrand (was DashList): names/meta/canonical, share text, #tlm client-id + recent-list migration, header screenshots.
// REDIRECT=1: hosts in OLD_HOSTS (comma-separated) redirect to the same path/query on SITE and carry tl_cid/tl_lists/tl_theme.
// No OpenAI: /categorize mocked, /ops noAi. Creates lists titled "DashTick test …" (cleaned up afterwards).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const SITE = process.env.SITE || BASE.replace(/\/$/, ''), OLDS = (process.env.OLD_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean);
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 250)); } return false; };
async function ctx(b, scheme) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme || 'light' });
  await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }));
  await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); });
  await c.route(/\/voice(\?|$)/, r => r.fulfill({ status: 500, body: 'voice disabled in test' }));
  await c.addInitScript(() => { localStorage.setItem('_bktest', '1'); window.__shared = null; navigator.share = d => { window.__shared = d; return Promise.resolve(); }; });
  return c;
}
async function mkList(p, title, items) {
  await p.goto(BASE + '?bk_test=1'); await p.click('#createBtn'); await p.waitForSelector('#rnT'); await p.fill('#rnT', title); await p.click('[data-a="save"]');
  await until(async () => (await p.textContent('#ttl')).includes(title));
  if (items) { await p.fill('#addInput', items); await p.press('#addInput', 'Enter'); await until(async () => (await p.$$('#items .it')).length >= items.split(',').length); }
  const id = new URL(p.url()).searchParams.get('l'); console.log('LISTID', id); return id;
}
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  // 1) names + meta
  let c = await ctx(b), p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto(BASE + '?bk_test=1'); await p.waitForSelector('#home:not(.hidden)');
  const m = await p.evaluate(() => { const q = s => (document.querySelector(s) || {}); const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent));
    return { title: document.title, h1: q('#home h1').textContent, tag: (q('#home .tag').textContent || ''), canon: q('link[rel=canonical]').href, ogs: q('meta[property="og:site_name"]').content,
      ogu: q('meta[property="og:url"]').content, ogi: q('meta[property="og:image"]').content, apple: q('meta[name="apple-mobile-web-app-title"]').content, ld: ld.map(x => x.name || (x.mainEntity && x.mainEntity[0].name)), html: document.documentElement.outerHTML }; });
  ok(m.h1 === 'DashTick', 'header h1 = ' + m.h1); ok(/^Free Shared Checklist You Can Talk To/.test(m.title) && /DashTick$/.test(m.title), 'title leads with checklist: ' + m.title);
  ok(m.tag === 'Any checklist · no accounts', 'tagline (any-checklist motto): ' + m.tag);
  ok(m.canon === SITE + '/' && m.ogu === SITE + '/' && m.ogi.split('?')[0] === SITE + '/og-image.jpg', 'canonical/og:url/og:image on ' + SITE);
  ok(m.ogs === 'DashTick' && m.apple === 'DashTick', 'og:site_name + apple title');
  ok(m.ld[0] === 'DashTick' && /DashTick/.test(m.ld[1]), 'JSON-LD: ' + m.ld.join(' | '));
  ok(!/Talkie Lists|DashList/i.test(m.html), 'no "Talkie Lists"/"DashList" left in page'); ok(OLDS.every(o => !m.html.includes(o)), 'no old host left in page');
  for (const t of ['light', 'dark']) { await c.clearCookies({ name: 'tl_theme' }); await p.evaluate(t => { localStorage.setItem('tl_theme', t); }, t); await p.reload(); await p.waitForSelector('#home:not(.hidden)'); await p.waitForTimeout(400);
    await p.screenshot({ path: OUT + 'after-phone-' + t + '-dashtick-header.png' }); }
  // 2) list page title + share text
  const id1 = await mkList(p, 'DashTick test groceries', 'Oat milk, Sourdough bread, 1 dozen eggs, Coffee beans, Lemons, Spinach');
  ok(/· DashTick$/.test(await p.title()), 'list tab title: ' + await p.title());
  const sb = await p.$('[data-a="share"], #shareBtn'); if (sb) { await sb.click(); await until(() => p.evaluate(() => !!window.__shared), 3000); }
  const sh = await p.evaluate(() => window.__shared); ok(sh && /on DashTick$/.test(sh.text) && sh.url.indexOf(new URL(BASE).origin) === 0, 'share text: ' + (sh && sh.text));
  for (const t of ['light', 'dark']) { await c.clearCookies({ name: 'tl_theme' }); await p.evaluate(t => localStorage.setItem('tl_theme', t), t); await p.reload(); await until(async () => (await p.$$('#items .it')).length >= 6); await p.waitForTimeout(500);
    await p.screenshot({ path: OUT + 'after-phone-' + t + '-dashtick-list.png' }); }
  const myCid = await p.evaluate(() => localStorage.getItem('tl_cid')); await c.close();
  // 2b) control: a fresh browser (no migration) DOES see the earlier adds as "Someone"
  c = await ctx(b); p = await c.newPage(); await p.goto(BASE + '?l=' + id1 + '&bk_test=1'); await p.waitForTimeout(4500);
  const bd0 = await p.evaluate(() => { const e = document.querySelector('#bellBd'); return e && getComputedStyle(e).display !== 'none' ? e.textContent : ''; });
  ok(!!bd0, 'control: un-migrated browser sees the activity badge (' + bd0 + ')'); await c.close();
  // 3) #tlm migration on the new host (what the edge redirect hands over)
  c = await ctx(b); p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto(BASE + '?bk_test=1'); const freshCid = await p.evaluate(() => localStorage.getItem('tl_cid'));
  const fake = 'ZZZZZZZZZZZZ';
  await p.goto(BASE + '?l=' + id1 + '&bk_test=1#tlm=' + myCid + '~' + id1 + '.' + fake + '~dark');
  await until(async () => (await p.textContent('#ttl')).includes('DashTick test'));
  const g = await p.evaluate(() => ({ cid: localStorage.getItem('tl_cid'), lists: JSON.parse(localStorage.getItem('tl_lists') || '[]').map(x => x.id), th: localStorage.getItem('tl_theme'), hash: location.hash, href: location.href, dt: document.documentElement.getAttribute('data-tpref') }));
  ok(freshCid && freshCid !== myCid && g.cid === myCid, 'migrated client id replaces a fresh one (' + myCid.slice(0, 4) + '…)');
  ok(g.lists.includes(id1) && g.lists.includes(fake), 'recent lists merged: ' + g.lists.length);
  ok(g.th === 'dark' && g.dt === 'dark', 'theme migrated and applied');
  ok(g.hash === '' && /\?l=/.test(g.href), 'fragment stripped, list query kept: ' + g.href.replace(/\?.*/, '?…'));
  const ck = Object.fromEntries((await c.cookies()).map(x => [x.name, x.value]));
  ok(ck.tl_cid === myCid && decodeURIComponent(ck.tl_lists || '').includes(id1) && ck.tl_theme === 'dark', 'cookies written on the new host');
  // own actions after migration are not shown back as "Someone"
  await p.fill('#addInput', 'Bananas'); await p.press('#addInput', 'Enter'); await until(async () => (await p.textContent('#items')).includes('Bananas')); await p.waitForTimeout(3500);
  const badge = await p.evaluate(() => { const e = document.querySelector('#bellBd'); return e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none' ? e.textContent : ''; });
  ok(!badge, 'own add after migration does not ring the bell (badge "' + badge + '")');
  await p.click('#homeBtn').catch(() => p.goto(BASE + '?bk_test=1')); await p.waitForSelector('#home:not(.hidden)'); await p.waitForTimeout(800);
  ok((await p.textContent('#home')).includes('DashTick test groceries'), 'migrated list shows in Recent on home');
  await c.close();
  // 4) redirect from the old hosts (optional)
  if (process.env.REDIRECT === '1') for (const OLD of OLDS) {
    c = await ctx(b); const exp = Math.floor(Date.now() / 1000) + 86400;
    await c.addCookies(['tl_cid', 'tl_lists', 'tl_theme'].map((n, k) => ({ name: n, value: [myCid, id1, 'dark'][k], domain: OLD, path: '/', expires: exp, secure: true, sameSite: 'Lax' })));
    p = await c.newPage(); const hops = []; p.on('response', r => { if (r.status() >= 300 && r.status() < 400) hops.push(r.status() + ' ' + r.url()); });
    await p.goto('https://' + OLD + '/?l=' + id1 + '&utm_source=test&bk_test=1'); await until(async () => (await p.textContent('#ttl')).includes('DashTick test'));
    const u = new URL(p.url()); const r = await p.evaluate(() => ({ cid: localStorage.getItem('tl_cid'), lists: JSON.parse(localStorage.getItem('tl_lists') || '[]').map(x => x.id), th: localStorage.getItem('tl_theme') }));
    ok(hops.length === 1 && hops[0].startsWith('301 https://' + OLD + '/'), OLD + ' answered one 301 hop: ' + hops.join(' , '));
    ok(u.host === new URL(SITE).host && u.searchParams.get('l') === id1 && u.searchParams.get('utm_source') === 'test' && !u.hash, OLD + ' list link lands on the same list on the site');
    ok(r.cid === myCid && r.lists.includes(id1) && r.th === 'dark', OLD + ': client id, recent lists, theme carried over');
    await c.close();
  }
  await b.close();
})();
