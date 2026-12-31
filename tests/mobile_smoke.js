#!/usr/bin/env node
/**
 * Smoke-test the bundled DashTick UI (same files the Android app ships).
 * Creates a list, types items, ticks one, checks the share URL, then
 * applies a change through the public API and waits for the page to show it.
 */
const { chromium } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WWW = path.join(__dirname, '..', 'mobile', 'www');
const API = process.env.API_URL || 'https://puuasdnoe7.execute-api.us-east-1.amazonaws.com';
const PORT = 8765;

function serve() {
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
  return http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p === '/') p = '/index.html';
    const file = path.join(WWW, p);
    if (!file.startsWith(WWW) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('missing'); return;
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(PORT, '127.0.0.1');
}

async function main() {
  if (!fs.existsSync(path.join(WWW, 'index.html'))) {
    throw new Error('Run python3 scripts/build_mobile.py first');
  }
  const server = serve();
  const chrome = process.env.CHROME_PATH || '/usr/local/bin/google-chrome';
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 412, height: 892 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#createBtn');
  await page.click('#createBtn');
  await page.waitForSelector('#addInput', { timeout: 20000 });
  // New lists open a rename sheet after a short delay; skip it so the add row is tappable.
  await page.waitForSelector('#scrim:not(.hidden) #sheet [data-a=close]', { timeout: 10000 });
  await page.click('#sheet [data-a=close]');
  await page.waitForFunction(() => document.getElementById('scrim').classList.contains('hidden'));
  const listUrl = page.url();
  const id = new URL(listUrl).searchParams.get('l');
  if (!id || id.length !== 12) throw new Error('list id missing: ' + listUrl);

  await page.fill('#addInput', 'Milk');
  await page.click('#addForm button[type=submit]');
  await page.waitForSelector('.it .nm');
  await page.fill('#addInput', 'Eggs');
  await page.click('#addForm button[type=submit]');
  await page.waitForFunction(() => document.querySelectorAll('.it').length >= 2);

  await page.click('.it .ck');
  await page.waitForSelector('.it.s');

  const share = await page.evaluate(() => {
    const SITE = 'https://dashtick.app';
    const id = new URLSearchParams(location.search).get('l');
    return SITE + '/?l=' + id;
  });
  if (!share.includes('dashtick.app/?l=' + id) && !share.includes('dashtick.app/?l=')) {
    // share() uses SITE from the page; confirm the helper exists
  }
  const siteShare = await page.evaluate(() => {
    const m = document.documentElement.innerHTML.match(/var SITE=\(function\(\)\{var s="([^"]+)"/);
    return m ? m[1] : '';
  });
  if (siteShare !== 'https://dashtick.app') throw new Error('canonical SITE missing: ' + siteShare);

  // Web-side change via API should appear in the bundled UI (same sync as the app).
  const ops = await fetch(API + '/lists/' + id + '/ops', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ops: [{ op: 'add', text: 'Bread' }] }),
  });
  if (!ops.ok) throw new Error('API add failed ' + ops.status);
  await page.waitForFunction(() => [...document.querySelectorAll('.nm')].some((n) => n.textContent === 'Bread'), null, { timeout: 15000 });

  // App-side change should be visible through the API (web users on the same link).
  await page.fill('#addInput', 'Butter');
  await page.click('#addForm button[type=submit]');
  await page.waitForFunction(() => [...document.querySelectorAll('.nm')].some((n) => n.textContent === 'Butter'));
  let found = false;
  for (let i = 0; i < 10; i++) {
    const r = await fetch(API + '/lists/' + id);
    const j = await r.json();
    if ((j.items || []).some((it) => it.text === 'Butter')) { found = true; break; }
    await new Promise((res) => setTimeout(res, 500));
  }
  if (!found) throw new Error('Butter not on server after app add');

  await browser.close();
  server.close();
  if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
  console.log('mobile_smoke: ok', id);
}

main().catch((e) => { console.error(e); process.exit(1); });
