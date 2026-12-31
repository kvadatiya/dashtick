// Home swipe-to-archive tests. Uses isolated browser contexts and mocked API data; no real lists are changed.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8000/';
const OUT = process.env.ARCHIVE_OUT || __dirname + '/redesign/';
const ids = ['ArchiveTest1', 'ArchiveTest2', 'ArchiveTest3'];
const titles = ['Trip packing list', 'Weekly chores', 'Party checklist'];
const lists = ids.map((id, i) => ({ id, title: titles[i], emoji: ['🧳', '🧹', '🎉'][i], open: 1, total: 1, preview: ['First item'], updatedAt: Date.now(), items: [] }));

async function run(browser) {
  let own = false;
  if (!browser) { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true }); own = true; }
  const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + 'archive: ' + m); if (!c) process.exitCode = 1; };
  const contexts = [];
  const errors = [];
  const wait = (p, ms = 650) => p.waitForTimeout(ms);
  const url = extra => BASE + '?' + (extra || '') + (extra ? '&' : '') + 'bk_test=1&lang=en';
  fs.mkdirSync(OUT, { recursive: true });

  async function make(mobile, scheme = 'light', archived = []) {
    const c = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1100, height: 850 },
      isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1, colorScheme: scheme, locale: 'en-US'
    });
    contexts.push(c);
    const state = { c, writes: [], delay: 0 };
    await c.addInitScript(({ lists, archived }) => {
      localStorage.setItem('_bktest', '1');
      if (!localStorage.getItem('_archive_seeded')) {
        localStorage.setItem('_archive_seeded', '1');
        localStorage.setItem('tl_lists', JSON.stringify(lists.map((l, i) => ({ id: l.id, title: l.title, emoji: l.emoji, seen: Date.now() - i }))));
        if (archived.length) localStorage.setItem('tl_archived', JSON.stringify(archived));
        localStorage.setItem('dt_speak_hint', '1');
      }
    }, { lists, archived });
    await c.route(url => /execute-api\..*amazonaws\.com/.test(url.href) || url.href.startsWith((process.env.API_URL || process.env.API || 'http://localhost:3000').replace(/\/$/, '') + '/lists'), async r => {
      const req = r.request(), u = new URL(req.url());
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      let body = {};
      if (u.pathname === '/lists' && req.method() === 'GET') {
        if (state.delay) await new Promise(res => setTimeout(res, state.delay));
        body = { lists, missing: [] };
      } else if (/^\/lists\/[A-Za-z0-9]{12}$/.test(u.pathname) && req.method() === 'GET') {
        body = lists.find(l => l.id === u.pathname.split('/')[2]) || {};
      } else if (!u.pathname.includes('/_rem/')) {
        if (req.method() !== 'GET') state.writes.push(req.method() + ' ' + u.pathname);
      }
      return r.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) });
    });
    const p = await c.newPage();
    p.on('pageerror', e => { errors.push(e.message); console.log('PAGEERROR', e.message); });
    state.p = p;
    if (mobile) state.cdp = await c.newCDPSession(p);
    await p.goto(url());
    await p.waitForSelector('#home:not(.hidden)');
    await wait(p);
    return state;
  }

  const row = (p, id, archived = false) => p.locator((archived ? '#archivedLists' : '#myLists') + ' .lswipe[data-id="' + id + '"]');
  async function gesture(st, id, mode, opts = {}) {
    const p = st.p, loc = row(p, id, !!opts.archived);
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    const x = b.x + b.width * .86, y = b.y + b.height / 2;
    const dist = mode === 'full' ? b.width * .72 : mode === 'partial' ? 78 : mode === 'small' ? 22 : 0;
    let dx = -dist, dy = 0;
    if (mode === 'vertical') { dx = 5; dy = -150; }
    if (opts.right) dx = Math.abs(dx);
    if (st.cdp) {
      await st.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) {
        await st.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 10, y: y + dy * i / 10 }] });
        await wait(p, 20);
      }
      if (opts.hold) return;
      await st.cdp.send('Input.dispatchTouchEvent', { type: opts.cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
    } else {
      await p.mouse.move(x, y); await p.mouse.down();
      await p.mouse.move(x + dx, y + dy, { steps: 10 });
      if (opts.hold) return;
      await p.mouse.up();
    }
    await wait(p);
  }
  const snap = p => p.evaluate(() => ({
    home: !document.getElementById('home').classList.contains('hidden'),
    active: [...document.querySelectorAll('#myLists .lcard')].map(x => x.dataset.id),
    archived: [...document.querySelectorAll('#archivedLists .lcard')].map(x => x.dataset.id),
    saved: JSON.parse(localStorage.getItem('tl_archived') || '[]'),
    collapsed: document.getElementById('archivedLists').classList.contains('hidden'),
    expanded: document.getElementById('archivedToggle').getAttribute('aria-expanded'),
    label: document.getElementById('archivedLabel').textContent,
    section: !document.getElementById('archivedSection').classList.contains('hidden'),
    has: document.body.classList.contains('has-lists'),
    mkt: getComputedStyle(document.getElementById('mkt')).display,
    stored: JSON.parse(localStorage.getItem('tl_lists') || '[]').length,
    overflow: document.documentElement.scrollWidth > window.innerWidth
  }));

  try {
    const st = await make(true), p = st.p;
    let s = await snap(p);
    ok(s.active.length === 3 && !s.section, 'initial lists visible and empty archive section hidden');

    await gesture(st, ids[0], 'small');
    s = await snap(p);
    ok(s.home && s.active.length === 3 && !(await row(p, ids[0]).evaluate(e => e.classList.contains('revealed'))), 'small swipe snaps back without opening or archiving');

    const scrollBefore = await p.evaluate(() => window.scrollY);
    await gesture(st, ids[1], 'vertical');
    s = await snap(p);
    const scrollAfter = await p.evaluate(() => window.scrollY);
    ok(s.home && s.active.length === 3 && s.archived.length === 0, 'vertical touch gesture does not archive (scroll ' + scrollBefore + ' -> ' + scrollAfter + ')');
    await p.evaluate(() => window.scrollTo(0, 0)); await wait(p, 300);

    await gesture(st, ids[0], 'partial', { cancel: true });
    s = await snap(p);
    ok(s.home && s.active.length === 3, 'cancelled touch gesture does not archive');

    await gesture(st, ids[0], 'partial', { hold: true });
    const visibleAction = await row(p, ids[0]).locator('.lswipe-act').evaluate(e => ({ opacity: getComputedStyle(e).opacity, text: e.textContent }));
    await p.screenshot({ path: OUT + 'archive-mobile-swipe-light.png' });
    await st.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(p);
    ok(visibleAction.opacity === '1' && visibleAction.text === 'Archive' && await row(p, ids[0]).evaluate(e => e.classList.contains('revealed')), 'partial touch swipe reveals Archive action');

    const cb = await row(p, ids[0]).boundingBox();
    await p.touchscreen.tap(cb.x + 100, cb.y + cb.height / 2);
    await wait(p);
    s = await snap(p);
    ok(s.home && s.active.length === 3 && !(await row(p, ids[0]).evaluate(e => e.classList.contains('revealed'))), 'tapping a revealed card closes it without opening the list');

    await gesture(st, ids[0], 'partial');
    await row(p, ids[0]).locator('.lswipe-act').tap({ position: { x: (await row(p, ids[0]).boundingBox()).width - 45, y: 30 } });
    await wait(p);
    s = await snap(p);
    ok(s.home && !s.active.includes(ids[0]) && s.archived.includes(ids[0]) && s.collapsed && s.label === 'Archived (1)', 'Archive action moves list into collapsed Archived (1)');

    await p.locator('#archiveUndo').tap(); await wait(p, 300);
    s = await snap(p);
    ok(s.active.length === 3 && !s.section, 'Undo restores archived list');

    await gesture(st, ids[0], 'full');
    s = await snap(p);
    ok(s.home && !s.active.includes(ids[0]) && s.saved.includes(ids[0]) && s.collapsed && !s.overflow, 'full touch swipe archives locally, stays home and keeps archive collapsed');
    await p.screenshot({ path: OUT + 'archive-mobile-collapsed.png', fullPage: true });

    await p.reload(); await p.waitForSelector('#home:not(.hidden)'); await wait(p);
    s = await snap(p);
    ok(s.archived.includes(ids[0]) && s.collapsed && s.expanded === 'false', 'archive persists and remains collapsed after reload');

    await p.locator('#archivedToggle').tap(); await wait(p, 300);
    s = await snap(p);
    ok(!s.collapsed && s.expanded === 'true' && await row(p, ids[0], true).isVisible(), 'tapping Archived header expands the section');

    await row(p, ids[0], true).locator('a.lcard').tap();
    await p.waitForSelector('#list:not(.hidden)');
    await p.waitForFunction(() => document.getElementById('ttl').textContent.includes('Trip packing list'));
    ok(true, 'tapping an archived list opens it');

    await p.goto(url('l=' + ids[0]));
    await p.waitForFunction(() => document.getElementById('ttl').textContent.includes('Trip packing list'));
    s = await snap(p);
    ok(!s.home && s.saved.includes(ids[0]), 'direct ?l= link opens archived list and preserves archive state');

    await p.locator('#homeBtn').tap(); await p.waitForSelector('#home:not(.hidden)'); await wait(p);

    const other = await make(true);
    const os = await snap(other.p);
    ok(os.active.length === 3 && !os.section, 'another device still sees all shared lists as active');
    await other.c.close();

    s = await snap(p);
    if (s.collapsed) { await p.locator('#archivedToggle').tap(); await wait(p, 300); }
    await gesture(st, ids[0], 'partial', { archived: true });
    const ua = await row(p, ids[0], true).locator('.lswipe-act').textContent();
    ok(ua === 'Unarchive' && await row(p, ids[0], true).evaluate(e => e.classList.contains('revealed')), 'partial swipe on archived list reveals Unarchive');
    await row(p, ids[0], true).locator('.lswipe-act').tap({ position: { x: (await row(p, ids[0], true).boundingBox()).width - 45, y: 30 } });
    await wait(p);
    s = await snap(p);
    ok(s.active.includes(ids[0]) && !s.archived.length && !s.section && !s.saved.length, 'Unarchive action returns list to main list and hides empty archive');

    await gesture(st, ids[0], 'full');
    await gesture(st, ids[1], 'full');
    await gesture(st, ids[2], 'full');
    s = await snap(p);
    ok(s.active.length === 0 && s.archived.length === 3 && s.collapsed && s.has && s.mkt === 'none' && s.stored === 3, 'all lists archived: returning-user home remains and no list is deleted');
    await p.reload(); await p.waitForSelector('#home:not(.hidden)'); await wait(p);
    s = await snap(p);
    ok(s.has && s.mkt === 'none' && s.collapsed && s.archived.length === 3 && !(await p.locator('#myLists .empty').count()), 'all archived lists remain returning-user state after reload');

    await p.locator('#archivedToggle').tap(); await wait(p, 300);
    await gesture(st, ids[1], 'full', { archived: true });
    s = await snap(p);
    ok(s.home && s.active.includes(ids[1]) && s.archived.length === 2, 'full touch swipe unarchives');
    await p.locator('#archivedToggle').tap(); await wait(p, 300);
    s = await snap(p);
    ok(s.collapsed, 'tapping Archived header again collapses it');

    await row(p, ids[1]).locator('a.lcard').tap();
    await p.waitForSelector('#list:not(.hidden)');
    ok(new URL(p.url()).searchParams.get('l') === ids[1], 'normal tap opens an active list');
    ok(st.writes.length === 0, 'archiving sends no backend writes' + (st.writes.length ? ': ' + st.writes.join(', ') : ''));

    const d = await make(false, 'dark'), q = d.p;
    await gesture(d, ids[0], 'partial');
    ok(await row(q, ids[0]).evaluate(e => e.classList.contains('revealed')), 'desktop mouse drag reveals Archive');
    await q.screenshot({ path: OUT + 'archive-desktop-swipe-dark.png' });
    await row(q, ids[0]).locator('.lswipe-act').click({ position: { x: (await row(q, ids[0]).boundingBox()).width - 45, y: 30 } });
    await wait(q);
    s = await snap(q);
    ok(s.archived.includes(ids[0]) && s.home && s.collapsed, 'desktop Archive button works in dark mode');
    await q.locator('#archivedToggle').click(); await wait(q, 300);
    await gesture(d, ids[0], 'full', { archived: true });
    s = await snap(q);
    ok(s.active.includes(ids[0]) && !s.archived.length && s.home, 'desktop full drag unarchives');
    await row(q, ids[2]).locator('a.lcard').click();
    await q.waitForSelector('#list:not(.hidden)');
    ok(new URL(q.url()).searchParams.get('l') === ids[2], 'desktop normal click opens list');

    d.delay = 1000;
    await q.goto(url()); await q.waitForSelector('#myLists .lcard'); await wait(q, 150);
    await gesture(d, ids[0], 'partial', { hold: true });
    await wait(q, 1100);
    await q.mouse.up(); await wait(q);
    ok(await row(q, ids[0]).evaluate(e => e.classList.contains('revealed')), 'async home refresh does not interrupt a swipe');

    ok(errors.length === 0, 'no page errors');
  } catch (e) {
    console.error(e);
    ok(false, 'test completed: ' + e.message);
  } finally {
    for (const c of contexts) { try { await c.close(); } catch (_) {} }
    if (own) await browser.close();
  }
}
module.exports = run;
if (require.main === module) run();
