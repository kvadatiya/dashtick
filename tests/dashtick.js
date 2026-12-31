// DashTick launch: landing layer for first-time visitors only, returning users go straight to the app, ?start= templates,
// 12 SEO guide pages (canonical, schema, internal links), icons/manifest, wordmark screenshots. No OpenAI (/categorize mocked, /ops noAi).
// Template lists are renamed in-flight to "DashTick test tpl …" so cleanup never touches real users' template lists.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const SITE = process.env.SITE || BASE.replace(/\/$/, '');
const TPL_TITLE = 'DashTick test tpl Trip packing list';
const PAGES = ['shared-checklist-app', 'ai-checklist', 'voice-checklist', 'easy-checklist-maker', 'free-shared-grocery-list-app', 'grocery-list-app-for-couples', 'voice-grocery-list', 'shared-packing-list', 'anylist-alternative', 'thanksgiving-shopping-list', 'christmas-shopping-list', 'whatsapp-list-reminders'];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 250)); } return false; };
async function ctx(b, scheme) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme || 'light' });
  await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }));
  await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); });
  await c.route(/\/lists$/, r => { if (r.request().method() !== 'POST') return r.continue(); const d = JSON.parse(r.request().postData() || '{}'); if (!/^DashTick test/.test(d.title || '') && d.title !== 'My checklist') d.title = 'DashTick test tpl ' + d.title; return r.continue({ postData: JSON.stringify(d) }); });
  await c.route(/\/voice(\?|$)/, r => r.fulfill({ status: 500, body: 'voice disabled in test' }));
  await c.addInitScript(() => { localStorage.setItem('_bktest', '1'); });
  return c;
}
const shotTheme = async (c, p, t) => { await c.clearCookies({ name: 'tl_theme' }); await p.evaluate(t => localStorage.setItem('tl_theme', t), t); await p.reload(); await p.waitForTimeout(700); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  await require('./archive')(b);
  // 1) first-time visitor: landing layer
  let c = await ctx(b), p = await c.newPage(); const errs = []; p.on('pageerror', e => { errs.push(e.message); console.log('PAGEERROR', e.message); });
  await p.goto(BASE + '?bk_test=1'); await p.waitForSelector('#home:not(.hidden)'); await p.evaluate(() => document.fonts.ready);
  const L = await p.evaluate(() => ({ mkt: getComputedStyle(document.getElementById('mkt')).display, cta: document.getElementById('createBtn').textContent.trim(),
    guides: [...document.querySelectorAll('#mkt .guides a')].map(a => a.getAttribute('href')), cmp: document.querySelectorAll('#mkt .cmp tbody tr').length,
    h1: document.querySelector('#home h1').textContent, wmT: getComputedStyle(document.querySelector('.wm-t')).color, wmD: getComputedStyle(document.querySelector('.wm-d')).color,
    icon: document.querySelector('link[rel=icon]').getAttribute('href'), man: !!document.querySelector('link[rel=manifest]'), lead: document.querySelector('#mkt .lead, #home .lead').textContent, chips: [...document.querySelectorAll('#mkt .chip2')].map(a => a.getAttribute('href')), ck: document.querySelectorAll('.cklinks a').length }));
  ok(L.lead === 'Free shared checklist you can talk to.', 'headline: ' + L.lead); ok(L.chips.length >= 7 && ['moving', 'chores', 'party', 'baby', 'todo'].every(k => L.chips.includes('/?start=' + k)), 'ready-made checklist chips: ' + L.chips.length); ok(L.ck >= 4, 'about section links checklist guides: ' + L.ck);
  ok(L.mkt !== 'none', 'first visit: landing layer visible'); ok(L.cta === 'Start a list', 'CTA reads "' + L.cta + '"');
  ok(L.guides.length === PAGES.length && PAGES.every(s => L.guides.includes('/' + s + '/')), 'landing links all ' + PAGES.length + ' guides'); ok(L.cmp >= 5, 'comparison table rows: ' + L.cmp);
  ok(L.h1 === 'DashTick', 'wordmark h1 text = ' + L.h1); ok(L.wmT === 'rgb(228, 87, 46)' && L.wmD === 'rgb(30, 27, 23)', 'wordmark colours light: Dash ' + L.wmD + ' / Tick ' + L.wmT);
  ok(L.icon === '/icon.svg' && L.man, 'favicon + manifest links');
  for (const t of ['light', 'dark']) { await shotTheme(c, p, t); await p.screenshot({ path: OUT + `after-phone-${t}-dashtick-landing.png` });
    await p.screenshot({ path: OUT + `after-phone-${t}-dashtick-header-crop.png`, clip: { x: 0, y: 0, width: 390, height: 120 } });
    if (t === 'dark') { const d = await p.evaluate(() => [getComputedStyle(document.querySelector('.wm-d')).color, getComputedStyle(document.querySelector('.wm-t')).color]);
      ok(d[0] === 'rgb(243, 238, 230)' && d[1] === 'rgb(255, 106, 64)', 'wordmark colours dark: ' + d.join(' / ')); } }
  await shotTheme(c, p, 'light');
  // full landing (long) screenshot once
  await p.screenshot({ path: OUT + 'after-phone-light-dashtick-landing-full.png', fullPage: true });
  // 2) ?start= template -> pre-filled list, URL cleaned, then returning-user behaviour
  await p.goto(BASE + '?start=packing&bk_test=1'); await p.waitForURL(/\?l=[A-Za-z0-9]{12}/, { timeout: 15000 });
  await until(async () => (await p.$$('#items .it')).length >= 20, 12000);
  const n = (await p.$$('#items .it')).length, ttl = await p.textContent('#ttl'); const id = new URL(p.url()).searchParams.get('l'); console.log('LISTID', id);
  ok(n >= 20 && /Trip packing list/.test(ttl), `?start=packing made "${ttl.trim()}" with ${n} items`);
  ok(!/start=/.test(p.url()), 'start param removed (reload does not duplicate)');
  const secs = await p.evaluate(() => [...document.querySelectorAll('#items .cat, #items .chd, #items [data-cat]')].length); ok(secs >= 1, 'template sections rendered (' + secs + ')');
  await p.click('#homeBtn'); await p.waitForSelector('#home:not(.hidden)'); await p.waitForTimeout(400);
  const R = await p.evaluate(() => ({ has: document.body.classList.contains('has-lists'), mkt: getComputedStyle(document.getElementById('mkt')).display, lists: document.querySelectorAll('#myLists .lcard').length }));
  ok(R.has && R.mkt === 'none' && R.lists >= 1, 'returning user: marketing hidden, own lists shown (' + R.lists + ')');
  await p.goto(BASE + '?l=' + id + '&bk_test=1'); await until(async () => (await p.textContent('#ttl')).includes('Trip packing list'));
  ok(await p.isHidden('#home') && await p.isVisible('#list') && (await p.textContent('#ttl')).includes('Trip packing list'), '?l= goes straight into the list');
  await c.close();
  // 3) unknown template falls back to home, no list created
  c = await ctx(b); p = await c.newPage(); let posted = 0; p.on('request', r => { if (r.method() === 'POST' && /\/lists$/.test(r.url())) posted++; });
  await p.goto(BASE + '?start=nope&bk_test=1'); await p.waitForSelector('#home:not(.hidden)'); await p.waitForTimeout(800); ok(posted === 0 && !/start=/.test(p.url()), 'unknown ?start= -> home, nothing created'); await c.close();
  // 4) SEO pages
  c = await ctx(b); p = await c.newPage();
  for (const s of PAGES) {
    const r = await p.goto(BASE + s + '/'); const st = r.status();
    const I = await p.evaluate(() => { const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map(x => JSON.parse(x.textContent)['@type']);
      return { h1: (document.querySelector('h1') || {}).textContent || '', canon: document.querySelector('link[rel=canonical]').href, ld, t: document.title, d: document.querySelector('meta[name=description]').content,
        starts: [...document.querySelectorAll('a[href^="/?start="]')].length, rel: [...document.querySelectorAll('.rel a')].length, words: document.querySelector('article').innerText.split(/\s+/).length, wm: document.querySelector('header .wm').textContent }; });
    ok(st === 200 && I.h1.length > 10 && I.canon === SITE + '/' + s + '/' && ['WebApplication', 'Article', 'FAQPage', 'BreadcrumbList'].every(x => I.ld.includes(x)) && I.starts >= 2 && I.rel === PAGES.length - 1 && I.t.length <= 75 && I.d.length <= 170 && I.wm === 'DashTick',
      `/${s}/ ${st} · ${I.words} words · ld ${I.ld.join(',')} · ${I.starts} start links · ${I.rel} related · title ${I.t.length}c desc ${I.d.length}c`);
  }
  const r2 = await p.goto(BASE + 'voice-grocery-list'); ok(new URL(p.url()).pathname === '/voice-grocery-list/' && r2.status() === 200, 'no-slash page URL redirects to the slash URL');
  for (const t of ['light', 'dark']) { await p.goto(BASE + 'christmas-shopping-list/'); await shotTheme(c, p, t); await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: OUT + `after-phone-${t}-dashtick-seo-christmas.png` }); }
  await c.close();
  // 5) assets
  for (const [u, ct] of [['icon.svg', 'image/svg+xml'], ['apple-touch-icon.png', 'image/png'], ['icon-512.png', 'image/png'], ['manifest.webmanifest', 'application/manifest+json'], ['og-image.jpg', 'image/jpeg'], ['sitemap.xml', 'xml']]) {
    const r = await fetch(BASE + u); ok(r.status === 200 && (r.headers.get('content-type') || '').includes(ct), `/${u} ${r.status} ${r.headers.get('content-type')}`); }
  const sm = await (await fetch(BASE + 'sitemap.xml')).text(); ok(PAGES.every(s => sm.includes(SITE + '/' + s + '/')) && sm.includes('<loc>' + SITE + '/</loc>'), 'sitemap lists home + ' + PAGES.length + ' guides on ' + SITE);
  ok(errs.length === 0, 'no page errors');
  await b.close();
})();
