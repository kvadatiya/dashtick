// WhatsApp reminders E2E in REMINDERS_MODE=mock (real API, real EventBridge one-shot schedule, NO WhatsApp: messages land in the
// reminders OUTBOX row, last 4 digits only). Uses a reserved +1 555 01xx test number. No OpenAI (/ops noAi, /categorize mocked).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
require('./helpers/browser');
const { execSync } = require('child_process');
const BASE = process.env.BASE || 'http://localhost:8000/', OUT = __dirname + '/redesign/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 250)); } return false; };
const L4 = String(1000 + Math.floor(Math.random() * 8999)), PHONE = '+15550100' + L4.slice(1), TO4 = PHONE.slice(-4);
const T0 = Date.now();
function outbox() {
  const j = JSON.parse(execSync(`AWS_PAGER= aws dynamodb query --region ${process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1'} --table-name ${process.env.REM_TABLE || 'dashtick-reminders'} --key-condition-expression "pk = :p AND sk > :s" --expression-attribute-values '{":p":{"S":"OUTBOX"},":s":{"S":"${T0}"}}' --output json`).toString());
  return j.Items.map(i => ({ to4: i.to4.S, text: i.text.S })).filter(i => i.to4 === TO4);
}
async function ctx(b, scheme, rem = true) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme });
  await c.route(/\/categorize$/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"assigned":0}' }));
  await c.route(/\/lists\/[A-Za-z0-9]{12}\/ops(\?|$)/, r => { const d = JSON.parse(r.request().postData() || '{}'); d.noAi = true; return r.continue({ postData: JSON.stringify(d) }); });
  await c.route(/\/voice(\?|$)/, r => r.fulfill({ status: 500, body: 'no voice in test' }));
  // hard guard: this test may only ever ask for codes/reminders for the never-send +1 555-010x sink numbers
  await c.route(/\/lists\/_rem\/(otp|verify|set|cancel)$/, r => { const d = JSON.parse(r.request().postData() || '{}');
    if (!String(d.phone || '').startsWith('+1555010')) { console.log('FAIL blocked a non-test number in /_rem'); process.exitCode = 1; return r.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"blocked by test guard"}' }); }
    return r.continue(); });
  await c.addInitScript(([rem, sc]) => { localStorage.setItem('_bktest', '1'); if (!localStorage.getItem('tl_theme_set')) { localStorage.setItem('tl_theme', sc); localStorage.setItem('tl_theme_set', '1'); } if (rem) localStorage.setItem('dl_rem', '1'); }, [rem, scheme]);
  return c;
}
const local = t => { const d = new Date(t), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const bell = (p, name) => p.locator(`#items .it:has-text("${name}") .rbtn`);
async function mkList(p, title, items) {
  await p.goto(BASE + '?bk_test=1'); await p.click('#createBtn'); await p.waitForSelector('#rnT'); await p.fill('#rnT', title); await p.click('[data-a="save"]');
  await until(async () => (await p.textContent('#ttl')).includes(title));
  await p.fill('#addInput', items); await p.press('#addInput', 'Enter'); await until(async () => (await p.$$('#items .it')).length >= items.split(',').length);
  const id = new URL(p.url()).searchParams.get('l'); console.log('LISTID', id); return id;
}
async function setAt(p, name, t) {
  await until(async () => !(await p.getAttribute(`#items .it:has-text("${name}")`, 'data-id')).startsWith('tmp'), 8000);   // wait for the server id
  await bell(p, name).click(); await p.waitForSelector('#remT', { state: 'visible' }); await p.fill('#remT', local(t)); await p.click('[data-a="save"]');
  const done = await until(async () => (await bell(p, name).getAttribute('aria-pressed')) === 'true', 8000);
  if (!done) console.log('FAIL could not set a reminder on ' + name + ' (' + ((await p.textContent('#remErr').catch(() => '')) || 'no error shown') + ')'), process.exitCode = 1;
}
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  // flag off for normal visitors
  let c0 = await ctx(b, 'light', false), p0 = await c0.newPage(); const idX = await mkList(p0, 'Reminder test groceries', 'Milk, Eggs, Bread, Coffee beans');
  const cfg = await (await fetch((process.env.API_URL || process.env.API || 'http://localhost:3000') + '/lists/_rem/config')).json();
  ok(PHONE.startsWith('+1555010') && PHONE.length === 12, 'test number is in the never-send +1 555-010x sink');
  if (cfg.open) ok((await p0.$$('.rbtn')).length === 4, 'bell shown to everyone (open, mode ' + cfg.mode + ')');
  else ok((await p0.$$('.rbtn')).length === 0, 'no bell without the preview flag (mode ' + cfg.mode + ')');
  await c0.close();
  const c = await ctx(b, 'light'), p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto(BASE + '?l=' + idX + '&bk_test=1'); await until(async () => (await p.$$('#items .it .rbtn')).length === 4);
  const lay = await p.evaluate(() => [...document.querySelectorAll('#items .it')].map(r => ({ h: Math.round(r.getBoundingClientRect().height), order: [...r.querySelectorAll('button')].map(x => x.className.split(' ')[0]).join(','),
    bw: Math.round(r.querySelector('.rbtn').getBoundingClientRect().width) })));
  ok(lay.every(r => r.order === 'rbtn,cbtn,del'), 'order bell, ☰, ✕: ' + lay[0].order);
  ok(lay.every(r => r.h >= 58 && r.h <= 62), 'rows stay ~60 px: ' + lay.map(r => r.h).join(','));
  ok(lay[0].bw >= 36, 'bell tap target ' + lay[0].bw + ' px');
  const fills = await p.evaluate(() => { const b = document.querySelector('.rbtn .bl'); return [getComputedStyle(b).fill, getComputedStyle(b).stroke]; });
  ok(fills[0] === 'rgb(255, 255, 255)' && /rgb\(30, 27, 23\)/.test(fills[1]), 'unset bell = white with dark outline (' + fills.join(' / ') + ')');
  await p.screenshot({ path: OUT + 'after-phone-light-reminder-rows-empty.png' });
  // tapping the bell does not check the item, and long-press still opens the edit menu
  await bell(p, 'Milk').click(); await p.waitForSelector('#remP');
  ok(!(await p.$('#items .it.s')), 'bell tap did not strike the item');
  await p.screenshot({ path: OUT + 'after-phone-light-reminder-number.png' });
  // country dropdown: default US +1; local number only; per-country length; pasted +numbers switch the country (never sent: not sink numbers)
  const cc = () => p.evaluate(() => ({ v: document.getElementById('remCcSel').value, lbl: document.getElementById('remCcLbl').textContent, err: document.getElementById('remErr').textContent, num: document.getElementById('remP').value }));
  let k = await cc(); ok(k.v === 'US' && /\+1▼/.test(k.lbl), 'country defaults to US +1 (' + k.lbl + ')');
  const opts = await p.$$eval('#remCcSel option', o => o.map(x => x.textContent));
  ok(/US\/Canada \+1/.test(opts[0]) && /India \+91/.test(opts[1]) && /United Kingdom \+44/.test(opts[2]) && opts.length > 235 && /Afghanistan \+93/.test(opts[4]), 'top: US/Canada, India, UK; then ' + (opts.length - 4) + ' countries A–Z with flags (' + opts[4] + ')');
  await p.fill('#remP', '206 555'); await p.click('[data-a="otp"]'); await p.waitForTimeout(200);
  k = await cc(); ok(/Too short for United States \(\+1\): enter 10 digits/.test(k.err), 'US length check: ' + k.err);
  await p.selectOption('#remCcSel', 'IN'); await p.fill('#remP', '98765 432'); await p.click('[data-a="otp"]'); await p.waitForTimeout(200);
  k = await cc(); ok(k.lbl.includes('+91') && /Too short for India/.test(k.err), 'India selected (' + k.lbl + '), length check: ' + k.err);
  await p.fill('#remP', ''); await p.focus('#remP');
  await p.evaluate(() => { const i = document.getElementById('remP'); i.value = '+44 7700 900123'; i.dispatchEvent(new Event('paste')); }); await p.waitForTimeout(150);
  k = await cc(); ok(k.v === 'GB' && k.num === '7700900123' && k.lbl.includes('+44'), 'pasted +44 number switches to UK and keeps the local part (' + k.num + ')');
  await p.screenshot({ path: OUT + 'after-phone-light-reminder-country.png' });
  await p.selectOption('#remCcSel', 'US');
  await p.fill('#remP', '1 ' + PHONE.slice(2, 5) + ' ' + PHONE.slice(5, 8) + ' ' + PHONE.slice(8)); await p.click('[data-a="otp"]'); await p.waitForSelector('#remC');
  let code = ''; await until(() => { const m = outbox().find(x => /Dash(List|Tick) code/.test(x.text)); if (m) code = m.text.match(/\d{6}/)[0]; return !!code; }, 15000);
  ok(code.length === 6, 'OTP landed in the mock outbox (•••' + TO4 + '), not on WhatsApp');
  await p.fill('#remC', code === '000000' ? '111111' : '000000'); await p.click('[data-a="ver"]'); await until(async () => /Wrong code/.test(await p.textContent('#remErr')), 5000);
  ok(/Wrong code/.test(await p.textContent('#remErr')), 'wrong code shows an error');
  await p.fill('#remC', code); await p.click('[data-a="ver"]'); await p.waitForSelector('#remT');
  const wa = await p.evaluate(() => JSON.parse(localStorage.getItem('dl_wa')));
  ok((await p.evaluate(() => localStorage.getItem('dl_cc'))) === 'US', 'chosen country remembered on this device (US)');
  ok(wa && wa.phone === PHONE && /^v1\./.test(wa.token) && wa.to === '•••' + TO4, 'number + proof token stored on this device');
  await p.screenshot({ path: OUT + 'after-phone-light-reminder-time.png' });
  await p.click('.qpk button:has-text("Tomorrow 9 AM")'); await p.click('[data-a="save"]');
  await until(async () => (await bell(p, 'Milk').getAttribute('aria-pressed')) === 'true');
  const f2 = await p.evaluate(() => getComputedStyle(document.querySelector('.rbtn.on .bl')).fill);
  ok(f2 === 'rgb(30, 27, 23)', 'set bell = solid filled (' + f2 + ')');
  ok(/Reminder set for Tomorrow, 9:00/.test(await p.textContent('#toastMsg')), 'toast: ' + (await p.textContent('#toastMsg')));
  await p.reload(); await until(async () => (await bell(p, 'Milk').getAttribute('aria-pressed')) === 'true');
  ok((await bell(p, 'Milk').getAttribute('aria-pressed')) === 'true' && (await bell(p, 'Eggs').getAttribute('aria-pressed')) === 'false', 'state survives reload, only that item filled');
  await p.waitForTimeout(400); await p.screenshot({ path: OUT + 'after-phone-light-reminder-rows-set.png' });
  await bell(p, 'Milk').click(); await p.waitForSelector('#remWhen');
  ok(/Tomorrow, 9:00/.test(await p.textContent('#remWhen')) && !!(await p.$('[data-a="cancel"]')), 'existing reminder: shows time + Cancel');
  await p.screenshot({ path: OUT + 'after-phone-light-reminder-edit.png' });
  await p.click('[data-a="cancel"]'); await until(async () => (await bell(p, 'Milk').getAttribute('aria-pressed')) === 'false');
  ok((await bell(p, 'Milk').getAttribute('aria-pressed')) === 'false', 'cancel empties the bell');
  // long-press still opens the edit menu; circle still checks
  const box = await p.locator('#items .it:has-text("Coffee") .nm').boundingBox();
  await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); await p.waitForTimeout(300); ok(!(await p.$('#items .it.s')), 'tapping the text still does not check');
  // COMBINE: Milk + Eggs (+ Bread then deleted) + another list's item, all due in the same minute -> ONE message
  const due = (Math.floor(Date.now() / 60000) + 2) * 60000 + 10000;
  await setAt(p, 'Milk', due); await setAt(p, 'Eggs', due + 30000); await setAt(p, 'Bread', due);
  ok((await p.$$('.rbtn.on')).length === 3, '3 bells filled');
  // rename Milk (reminder survives), check Eggs (reminder kept), delete Bread (reminder cancelled)
  await p.click('#items .it:has-text("Milk") .cbtn'); await p.waitForSelector('#itN'); await p.fill('#itN', 'Oat milk'); await p.press('#itN', 'Enter'); await p.waitForTimeout(600); await p.keyboard.press('Escape').catch(() => {});
  await p.evaluate(() => { const s = document.getElementById('scrim'); if (s && !s.classList.contains('hidden')) s.click(); });
  await until(async () => (await p.textContent('#items')).includes('Oat milk'));
  await p.click('#items .it:has-text("Eggs") .ck'); await until(async () => !!(await p.$('#items .it.s:has-text("Eggs") .rbtn.on')));
  ok(!!(await p.$('#items .it.s:has-text("Eggs") .rbtn.on')), 'checked item keeps its (filled) bell');
  await p.click('#items .it:has-text("Bread") .del'); await until(async () => !(await p.textContent('#items')).includes('Bread'));
  const idY = await mkList(p, 'Reminder test trip', 'Passports, Sunscreen'); await until(async () => (await p.$$('#items .it .rbtn')).length === 2);
  await setAt(p, 'Passports', due + 45000);
  // another device on the same list sees nothing filled
  const c2 = await ctx(b, 'light'), p2 = await c2.newPage(); await p2.goto(BASE + '?l=' + idX + '&bk_test=1'); await until(async () => (await p2.$$('#items .it .rbtn')).length >= 2); await p2.waitForTimeout(1500);
  ok((await p2.$$('.rbtn.on')).length === 0, 'other device: no filled bells (reminders are personal)'); await c2.close();
  // dark screenshots
  await p.goto(BASE + '?l=' + idX + '&bk_test=1'); await c.clearCookies({ name: 'tl_theme' }); await p.evaluate(() => localStorage.setItem('tl_theme', 'dark')); await p.reload();
  await until(async () => (await p.$$('.rbtn.on')).length >= 1); await p.waitForTimeout(500);
  const fd = await p.evaluate(() => [getComputedStyle(document.querySelector('.rbtn.on .bl')).fill, getComputedStyle(document.querySelector('.rbtn:not(.on) .bl')).stroke]);
  ok(/rgb\(2[34]\d, 2[34]\d, 2[23]\d\)/.test(fd[0]) && /rgb\(2[34]\d/.test(fd[1]), 'dark: filled = light ink, empty = light outline (' + fd.join(' / ') + ')');
  await p.screenshot({ path: OUT + 'after-phone-dark-reminder-rows.png' });
  await bell(p, 'Oat milk').click(); await p.waitForSelector('#remWhen'); await p.waitForTimeout(300); await p.screenshot({ path: OUT + 'after-phone-dark-reminder-edit.png' });
  await p.evaluate(() => document.querySelector('[data-a="close"]').click());
  const saved = await p.evaluate(() => localStorage.getItem('dl_wa')); await p.evaluate(() => { localStorage.removeItem('dl_wa'); localStorage.setItem('dl_cc', 'IN'); });
  await bell(p, 'Coffee').click(); await p.waitForSelector('#remP'); await p.fill('#remP', '98765 43210'); await p.waitForTimeout(300);
  ok((await p.textContent('#remCcLbl')).includes('+91'), 'remembered country (India) preselected on next use');
  await p.screenshot({ path: OUT + 'after-phone-dark-reminder-country.png' });
  await p.evaluate(s => { document.querySelector('[data-a="close"]').click(); localStorage.setItem('dl_wa', s); localStorage.setItem('dl_cc', 'US'); }, saved);
  await bell(p, 'Coffee').click(); await p.waitForSelector('#remT'); await p.waitForTimeout(300); await p.screenshot({ path: OUT + 'after-phone-dark-reminder-time.png' });
  await p.evaluate(() => document.querySelector('[data-a="close"]').click());
  // wait for the scheduler
  console.log('waiting for the one-shot schedule at', new Date(due).toLocaleTimeString());
  let msgs = []; await until(() => { msgs = outbox().filter(x => /DashTick reminder/.test(x.text)); return msgs.length > 0 && Date.now() > due + 30000; }, Math.max(0, due - Date.now()) + 150000);
  ok(msgs.length === 1, 'ONE combined message for this number (got ' + msgs.length + ')');
  const t = (msgs[0] || {}).text || ''; console.log('---\n' + t + '\n---');
  const gx = t.split('\n\n').find(x => /Reminder test groceries/.test(x)) || '', gy = t.split('\n\n').find(x => /Reminder test trip/.test(x)) || '';
  ok(/• Oat milk/.test(gx) && /• Eggs \(already checked off\)/.test(gx) && /\?l=/.test(gx) && /• Passports/.test(gy) && /\?l=/.test(gy), 'grouped by list with links; rename kept; checked labelled');
  ok(!/Bread/.test(t), 'deleted item not sent');
  ok(t.includes((process.env.SITE || BASE.replace(/\/$/, '')) + '/?l=' + idX) && t.includes((process.env.SITE || BASE.replace(/\/$/, '')) + '/?l=' + idY), 'list links point at the site');
  await p.reload(); await p.waitForTimeout(1500); ok((await p.$$('.rbtn.on')).length === 0, 'bells clear after the reminder went out');
  await b.close();
})();
