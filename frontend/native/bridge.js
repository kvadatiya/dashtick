/* DashTick native bridge. Bundled only inside the Android/iOS apps.
   The website never loads this file. Shared checklist UI stays in index.html. */
(function () {
  var SITE = 'https://dashtick.app';
  var API_HINT = /execute-api\.[a-z0-9-]+\.amazonaws\.com|\/lists/;
  var CACHE_KEY = 'dt_offline_lists_v1';
  var HOME_KEY = 'dt_offline_home_v1';
  var QUEUE_KEY = 'dt_offline_ops_v1';
  var MIC_KEY = 'dt_mic_explained';
  window.DT_SITE = SITE;

  function cap() { return window.Capacitor; }
  function plugin(name) {
    var c = cap();
    return c && c.Plugins && c.Plugins[name] ? c.Plugins[name] : null;
  }
  function isNative() {
    var c = cap();
    return !!(c && c.isNativePlatform && c.isNativePlatform());
  }

  function readJson(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function cacheList(list) {
    if (!list || !list.id) return;
    var all = readJson(CACHE_KEY, {});
    all[list.id] = { savedAt: Date.now(), list: list };
    var ids = Object.keys(all);
    if (ids.length > 40) {
      ids.sort(function (a, b) { return (all[a].savedAt || 0) - (all[b].savedAt || 0); });
      ids.slice(0, ids.length - 40).forEach(function (id) { delete all[id]; });
    }
    writeJson(CACHE_KEY, all);
  }
  function cachedList(id) {
    var row = readJson(CACHE_KEY, {})[id];
    return row && row.list ? row.list : null;
  }

  function applyLocalOps(list, ops) {
    list = JSON.parse(JSON.stringify(list || { items: [] }));
    list.items = list.items || [];
    (ops || []).forEach(function (op) {
      if (!op || !op.op) return;
      if (op.op === 'add' && op.text) {
        var text = String(op.text);
        var dup = list.items.filter(function (i) { return i.text.toLowerCase() === text.toLowerCase(); })[0];
        if (dup) { dup.struck = false; if (op.qty) dup.qty = op.qty; return; }
        list.items.push({ id: 'off' + Math.random().toString(36).slice(2, 10), text: text, qty: op.qty || '', struck: false });
      } else if (op.op === 'strike' || op.op === 'unstrike') {
        list.items.forEach(function (i) { if (i.id === op.id) { i.struck = op.op === 'strike'; if (i.struck) i.struckAt = Date.now(); } });
      } else if (op.op === 'delete') {
        list.items = list.items.filter(function (i) { return i.id !== op.id; });
      } else if (op.op === 'deleteAll') {
        list.items = [];
      } else if (op.op === 'clearStruck') {
        list.items = list.items.filter(function (i) { return !i.struck; });
      } else if (op.op === 'update') {
        list.items.forEach(function (i) {
          if (i.id !== op.id) return;
          if (op.text) i.text = op.text;
          if ('qty' in op) i.qty = op.qty;
          if ('note' in op) i.note = op.note;
        });
      } else if (op.op === 'rename') {
        if (op.title) list.title = op.title;
        if ('emoji' in op) list.emoji = op.emoji;
      }
    });
    list.v = (list.v || 0) + 1;
    return list;
  }

  function setOffline(on) {
    var el = document.getElementById('dtOffline');
    if (!el) return;
    el.hidden = !on;
  }

  function queueOps(id, body) {
    var q = readJson(QUEUE_KEY, []);
    q.push({ id: id, body: body, at: Date.now() });
    writeJson(QUEUE_KEY, q.slice(-80));
  }

  var flushing = false;
  function flushQueue() {
    if (flushing) return Promise.resolve();
    var q = readJson(QUEUE_KEY, []);
    if (!q.length) return Promise.resolve();
    flushing = true;
    var orig = window.__dtOrigFetch;
    function next() {
      var item = q[0];
      if (!item) { writeJson(QUEUE_KEY, []); flushing = false; setOffline(false); return Promise.resolve(); }
      return orig(API_BASE() + '/lists/' + item.id + '/ops', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item.body)
      }).then(function (r) {
        if (!r.ok) throw new Error('sync failed');
        q.shift(); writeJson(QUEUE_KEY, q); return next();
      }).catch(function () { flushing = false; setOffline(true); });
    }
    return next();
  }

  function API_BASE() {
    try {
      var m = document.documentElement.innerHTML.match(/var API="([^"]+)"/);
      if (m) return m[1];
    } catch (e) {}
    return '';
  }

  function jsonResponse(obj, status) {
    return new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
  }

  function listIdFromPath(url) {
    try {
      var u = new URL(url, location.href);
      var q = u.searchParams.get('l');
      if (q && /^[A-Za-z0-9]{12}$/.test(q)) return q;
      var path = u.pathname || '';
      var m = path.match(/\/([A-Za-z0-9]{12})\/?$/);
      if (m) return m[1];
      if (u.protocol === 'dashtick:') {
        var bits = (u.host + '/' + path).split('/').filter(Boolean);
        for (var i = 0; i < bits.length; i++) if (/^[A-Za-z0-9]{12}$/.test(bits[i])) return bits[i];
      }
    } catch (e) {}
    return '';
  }
  window.DT_listIdFromUrl = listIdFromPath;

  function shotMode(url) {
    try { return new URL(url, location.href).searchParams.get('dtshot') || ''; }
    catch (e) {
      var m = String(url || '').match(/[?&]dtshot=([a-z]+)/);
      return m ? m[1] : '';
    }
  }
  function listReady() {
    var list = document.getElementById('list');
    var ttl = document.getElementById('ttl');
    var items = document.getElementById('items');
    if (!list || list.classList.contains('hidden') || !ttl || !items) return false;
    var title = String(ttl.textContent || '').trim();
    if (!title || title === '…' || title === '...') return false;
    if (/Loading/.test(items.textContent || '')) return false;
    return !!items.querySelector('.it');
  }
  function openListId(id, shot) {
    if (!id) return;
    var mode = shot === true ? 'share' : (shot || '');
    var url = '/?l=' + id + (mode ? '&dtshot=' + encodeURIComponent(mode) : '');
    if (location.search.indexOf('l=' + id) >= 0 && !mode) return;
    location.href = url;
  }
  function maybeScreenshotMode() {
    var mode = shotMode(location.href) || window.__dtShotMode || '';
    if (!mode) return;
    var tries = 0;
    var t = setInterval(function () {
      tries += 1;
      if (!listReady()) {
        if (tries > 80) clearInterval(t);
        return;
      }
      clearInterval(t);
      var hint = document.getElementById('micHint');
      if (mode === 'speak') {
        if (hint) hint.classList.remove('hidden');
        return;
      }
      if (hint) hint.classList.add('hidden');
      if (mode === 'share') {
        var btn = document.getElementById('shareBtn');
        if (btn) btn.click();
      }
    }, 250);
  }

  function installFetchWrap() {
    if (window.__dtOrigFetch) return;
    window.__dtOrigFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var isApi = API_HINT.test(url);
      if (!isApi) return window.__dtOrigFetch(input, init);

      return window.__dtOrigFetch(input, init).then(function (res) {
        if (method === 'GET' && res.ok) {
          res.clone().json().then(function (j) {
            if (j && j.id && j.items) cacheList(j);
            if (j && j.list && j.list.id) cacheList(j.list);
            if (j && j.lists) writeJson(HOME_KEY, j);
          }).catch(function () {});
        }
        setOffline(false);
        if (readJson(QUEUE_KEY, []).length) flushQueue();
        return res;
      }).catch(function (err) {
        setOffline(true);
        var path = '';
        try { path = new URL(url, location.href).pathname + new URL(url, location.href).search; } catch (e) { path = url; }
        if (method === 'GET') {
          var one = path.match(/\/lists\/([A-Za-z0-9]{12})/);
          if (one) {
            var cached = cachedList(one[1]);
            if (cached) return jsonResponse(cached);
          }
          if (/\/lists\?ids=/.test(url) || /\/lists\?ids=/.test(path)) {
            var home = readJson(HOME_KEY, null);
            if (home) return jsonResponse(home);
          }
        }
        if (method === 'POST' && /\/lists\/([A-Za-z0-9]{12})\/ops/.test(url)) {
          var id = url.match(/\/lists\/([A-Za-z0-9]{12})\/ops/)[1];
          var body = {};
          try { body = JSON.parse((init && init.body) || '{}'); } catch (e) {}
          queueOps(id, body);
          var base = cachedList(id) || { id: id, title: 'List', items: [], v: 0 };
          var next = applyLocalOps(base, body.ops || []);
          cacheList(next);
          return jsonResponse({ list: next, undo: [], summary: {} });
        }
        throw err;
      });
    };
  }

  function installShareWrap() {
    var Share = plugin('Share');
    if (!Share || !navigator) return;
    var orig = navigator.share ? navigator.share.bind(navigator) : null;
    navigator.share = function (data) {
      data = data || {};
      return Share.share({
        title: data.title || 'DashTick',
        text: data.text || '',
        url: data.url || '',
        dialogTitle: 'Share list'
      }).catch(function () { return orig ? orig(data) : Promise.reject(); });
    };
  }

  function hapticTick() {
    var H = plugin('Haptics');
    if (H && H.impact) H.impact({ style: 'LIGHT' }).catch(function () {});
  }

  function syncChrome() {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark' ||
      (!document.documentElement.getAttribute('data-theme') && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    var StatusBar = plugin('StatusBar');
    if (StatusBar) {
      try { StatusBar.setStyle({ style: dark ? 'DARK' : 'LIGHT' }); } catch (e) {}
      try { StatusBar.setBackgroundColor({ color: dark ? '#131110' : '#f6f3ee' }); } catch (e) {}
    }
    var Splash = plugin('SplashScreen');
    if (Splash && Splash.hide) Splash.hide().catch(function () {});
  }

  function explainMic() {
    if (!isNative()) return Promise.resolve(true);
    try { if (localStorage.getItem(MIC_KEY) === '1') return Promise.resolve(true); } catch (e) {}
    return new Promise(function (resolve) {
      var sheet = document.getElementById('dtMicSheet');
      if (!sheet) { resolve(true); return; }
      sheet.hidden = false;
      function done(ok) {
        sheet.hidden = true;
        try { localStorage.setItem(MIC_KEY, '1'); } catch (e) {}
        resolve(ok);
      }
      sheet.querySelector('[data-a=allow]').onclick = function () { done(true); };
      sheet.querySelector('[data-a=skip]').onclick = function () { done(false); };
    });
  }

  function installMicGate() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    var orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = function (constraints) {
      return explainMic().then(function (ok) {
        if (!ok) {
          var err = new Error('Microphone permission skipped');
          err.name = 'NotAllowedError';
          throw err;
        }
        return orig(constraints);
      });
    };
  }

  function installExternalLinks() {
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || href.indexOf('?l=') >= 0 || href.indexOf('?start=') >= 0) return;
      var abs;
      try { abs = new URL(href, SITE + '/'); } catch (err) { return; }
      var local = abs.origin === location.origin;
      var site = abs.origin === SITE;
      if (local && (abs.pathname === '/' || abs.pathname === '/index.html')) return;
      if (site || abs.protocol === 'http:' || abs.protocol === 'https:') {
        if (local && abs.pathname.indexOf('/privacy') === 0) {
          e.preventDefault();
          location.href = 'privacy.html';
          return;
        }
        if (!local || site) {
          e.preventDefault();
          var Browser = plugin('Browser');
          if (Browser && Browser.open) Browser.open({ url: abs.href });
          else window.open(abs.href, '_blank');
        }
      }
    }, true);
  }

  function installBackButton() {
    var App = plugin('App');
    if (!App || !App.addListener) return;
    App.addListener('backButton', function () {
      var list = document.getElementById('list');
      var home = document.getElementById('home');
      if (list && !list.classList.contains('hidden')) {
        var btn = document.getElementById('homeBtn');
        if (btn) btn.click();
        return;
      }
      if (home && !home.classList.contains('hidden') && App.exitApp) App.exitApp();
    });
    App.addListener('appUrlOpen', function (ev) {
      openListId(listIdFromPath(ev && ev.url), shotMode(ev && ev.url));
    });
    App.addListener('appStateChange', function (st) {
      if (st && st.isActive) flushQueue();
    });
  }

  function injectChrome() {
    document.documentElement.classList.add('dt-native');
    if (!document.getElementById('dtOffline')) {
      var bar = document.createElement('div');
      bar.id = 'dtOffline';
      bar.hidden = true;
      bar.textContent = 'Offline — showing saved lists. Edits sync when you reconnect.';
      var wrap = document.querySelector('.wrap') || document.body;
      wrap.insertBefore(bar, wrap.firstChild);
    }
    if (!document.getElementById('dtMicSheet')) {
      var sheet = document.createElement('div');
      sheet.id = 'dtMicSheet';
      sheet.hidden = true;
      sheet.innerHTML = '<div class="card" role="dialog" aria-labelledby="dtMicTitle"><h2 id="dtMicTitle">Use the microphone?</h2><p>DashTick records only while you tap or hold the orange speak button. Audio is sent to turn speech into list changes, then discarded. You can type instead.</p><div class="row"><button type="button" class="sec" data-a="skip">Not now</button><button type="button" class="pri" data-a="allow">Continue</button></div></div>';
      document.body.appendChild(sheet);
    }
    var foot = document.querySelector('#home .foot');
    if (foot && !document.querySelector('.dt-native-links')) {
      var links = document.createElement('p');
      links.className = 'dt-native-links';
      links.innerHTML = '<a href="privacy.html">Privacy</a><a href="https://dashtick.app/how-to">How to use DashTick</a>';
      foot.parentNode.insertBefore(links, foot.nextSibling);
    }
  }

  function boot() {
    injectChrome();
    installFetchWrap();
    installShareWrap();
    installMicGate();
    installExternalLinks();
    installBackButton();
    syncChrome();
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('.ck')) hapticTick();
    }, true);
    var themeObs = new MutationObserver(syncChrome);
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-tpref'] });
    window.addEventListener('online', function () { setOffline(false); flushQueue(); });
    window.addEventListener('offline', function () { setOffline(true); });
    if (!navigator.onLine) setOffline(true);

    var App = plugin('App');
    if (App && App.getLaunchUrl) {
      App.getLaunchUrl().then(function (ret) {
        var id = listIdFromPath(ret && ret.url);
        if (id) openListId(id, shotMode(ret && ret.url));
      }).catch(function () {});
    }
    var startId = listIdFromPath(location.href);
    if (startId && location.search.indexOf('l=') < 0) openListId(startId, shotMode(location.href));
    maybeScreenshotMode();
    fetch('ci-open.txt', { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (text) {
      var parts = String(text || '').trim().split(/\s+/);
      if (parts[0] && /^[A-Za-z0-9]{12}$/.test(parts[0])) {
        window.__dtShotMode = parts[1] || 'list';
        openListId(parts[0], window.__dtShotMode);
        maybeScreenshotMode();
      }
    }).catch(function () {});
  }

  installFetchWrap();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
