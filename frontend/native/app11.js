/* DashTick 1.1 native home, voice-create, and local reminders.
   Loaded only inside the Android and iOS apps. */
(function () {
  function cap() { return window.Capacitor; }
  function plugin(name) {
    var c = cap();
    return c && c.Plugins && c.Plugins[name] ? c.Plugins[name] : null;
  }
  function isNative() {
    var c = cap();
    return !!(c && c.isNativePlatform && c.isNativePlatform());
  }
  if (!isNative()) return;

  var REM_KEY = "dt_local_rems_v1";
  var SHARED_KEY = "dt_shared_lists_v1";
  var EXPLAIN_KEY = "dt_notify_explained";
  var API = "";
  var homeBusy = false;
  var homeRec = null;
  var homeChunks = [];
  var homeStream = null;
  var homeRecording = false;
  var homeT0 = 0;
  var searchQ = "";
  var editing = false;

  function $(id) { return document.getElementById(id); }
  function readJson(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function apiBase() {
    if (API) return API;
    try {
      var m = document.documentElement.innerHTML.match(/var API="([^"]+)"/);
      if (m) API = m[1];
    } catch (e) {}
    return API;
  }
  function cid() {
    try { return localStorage.getItem("tl_cid") || ""; } catch (e) { return ""; }
  }
  function mine() {
    try {
      var a = JSON.parse(localStorage.getItem("tl_lists") || "[]");
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function archivedIds() {
    try {
      var a = JSON.parse(localStorage.getItem("tl_archived") || "[]");
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function sharedIds() { return readJson(SHARED_KEY, []); }
  function markShared(id) {
    if (!id) return;
    var ids = sharedIds();
    if (ids.indexOf(id) < 0) { ids.push(id); writeJson(SHARED_KEY, ids); }
  }
  function reminders() { return readJson(REM_KEY, []); }
  function saveReminders(rows) { writeJson(REM_KEY, rows); }

  function noteId(listId, itemId) {
    var s = String(listId) + ":" + String(itemId), h = 0;
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    var n = Math.abs(h) % 2147483646;
    return n || 1;
  }

  function fmtWhen(t) {
    var d = new Date(t), n = new Date();
    var tm = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    var dd = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var nd = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    var k = Math.round((dd - nd) / 864e5);
    var day = k === 0 ? "Today" : k === 1 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    return day + ", " + tm;
  }

  function iconFor(title, emoji) {
    var t = String(title || "").toLowerCase();
    if (/grocer|shop|market|costco/.test(t) || emoji === "🛒") return "cart";
    if (/pack|trip|travel|maui|flight/.test(t) || emoji === "🧳" || emoji === "✈️") return "bag";
    if (/baby|daycare|diaper/.test(t) || emoji === "🍼") return "baby";
    if (/home|chore|house/.test(t) || emoji === "🏠" || emoji === "🧹") return "home";
    return "list";
  }
  function colorFor(kind, done, total) {
    if (total && done === total) return "#34A873";
    return { cart: "#E4572E", bag: "#0A84FF", baby: "#8E6AD8", home: "#34A873", list: "#E4572E" }[kind] || "#E4572E";
  }
  var ICONS = {
    cart: '<path d="M2.5 3.5h2.3l2.6 11.2a1.5 1.5 0 0 0 1.5 1.2h9.4l2.2-8.5H6"/><circle cx="9.5" cy="20" r="1.2"/><circle cx="17.5" cy="20" r="1.2"/>',
    bag: '<rect x="5" y="6.5" width="14" height="14" rx="2.5"/><path d="M9 6.5V4.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4.5v2M9.5 11v6M14.5 11v6"/>',
    baby: '<path d="M10 3.5h4v3l1.5 2h-7L10 6.5z"/><path d="M8.5 8.5 7 11v8.5A2 2 0 0 0 9 21.5h6a2 2 0 0 0 2-2V11l-1.5-2.5M12 12h2.5M12 15.5h2.5"/>',
    home: '<path d="m3 10.5 9-7.5 9 7.5"/><path d="M5.5 9v11h13V9"/><path d="m9 14.5 2.2 2.2 4-4.5"/>',
    list: '<path d="M8 7h11M8 12h11M8 17h7"/><circle cx="4.5" cy="7" r=".7" fill="currentColor"/><circle cx="4.5" cy="12" r=".7" fill="currentColor"/><circle cx="4.5" cy="17" r=".7" fill="currentColor"/>'
  };

  function injectHome() {
    var home = $("home");
    if (!home || $("dtHome")) return;
    var shell = document.createElement("div");
    shell.id = "dtHome";
    shell.innerHTML =
      '<div class="dt-nav">' +
        '<div class="dt-brand"><svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="dt11g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7a062"/><stop offset="1" stop-color="#df4a24"/></linearGradient></defs><rect width="48" height="48" rx="13" fill="url(#dt11g)"/><path d="M9.5 25h7.5" stroke="#fff" stroke-width="4.6" stroke-linecap="round"/><path d="M21.5 24.6l5.2 5.4 11.8-12.6" fill="none" stroke="#fff" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Dash<b>Tick</b></span></div>' +
        '<button type="button" class="dt-more" id="dtMore" aria-label="More options and settings"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button>' +
      "</div>" +
      '<label class="dt-search"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/></svg><input id="dtSearch" type="search" placeholder="Search lists" aria-label="Search lists"></label>' +
      '<button type="button" class="dt-reminder" id="dtReminder" hidden></button>' +
      '<div class="dt-section"><h2>Active lists</h2><button type="button" class="dt-edit" id="dtEdit">Edit</button></div>' +
      '<div class="dt-group" id="dtLists"></div>' +
      '<div class="dt-group dt-lower" id="dtUtility"></div>' +
      '<p class="dt-foot">Swipe left on a list to archive it</p>' +
      '<div class="dt-voice-status" id="dtVoiceStatus" role="status" aria-live="polite" hidden></div>' +
      '<div class="dt-bottom"><div class="dt-actions">' +
        '<button type="button" class="dt-new" id="dtNew"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 4.5v15M4.5 12h15"/></svg>New list</button>' +
        '<button type="button" class="dt-voice" id="dtHomeMic" aria-label="Create a list by voice" aria-busy="false"><span class="dt-spin" aria-hidden="true"></span><svg class="dt-mic-ico" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg></button>' +
      '</div><div class="dt-hint" id="dtHint">Tap the microphone and say what you need</div></div>';
    home.insertBefore(shell, home.firstChild);

    $("dtSearch").addEventListener("input", function () {
      searchQ = this.value.trim().toLowerCase();
      paintHome();
    });
    $("dtEdit").addEventListener("click", function () {
      editing = !editing;
      this.textContent = editing ? "Done" : "Edit";
      $("home").classList.toggle("dt-editing", editing);
    });
    $("dtNew").addEventListener("click", function () {
      var b = $("createBtn");
      if (b) b.click();
    });
    $("dtMore").addEventListener("click", openMenu);
    $("dtReminder").addEventListener("click", function () {
      var id = this.getAttribute("data-id");
      if (id) location.href = "/?l=" + id;
    });
    wireHomeMic();
  }

  function paintHome() {
    if (!$("dtHome")) return;
    var info = window.__homeInfo || {};
    var archived = archivedIds();
    var shared = sharedIds();
    var rows = mine().filter(function (m) { return archived.indexOf(m.id) < 0; });
    var html = "";
    rows.forEach(function (m) {
      var i = info[m.id] || {};
      var title = i.title || m.title || "List";
      var previewBits = i.preview || [];
      var total = typeof i.total === "number" ? i.total : 0;
      var open = typeof i.open === "number" ? i.open : 0;
      var done = Math.max(0, total - open);
      var hay = (title + " " + previewBits.join(" ")).toLowerCase();
      if (searchQ && hay.indexOf(searchQ) < 0) return;
      var kind = iconFor(title, i.emoji || m.emoji);
      var color = colorFor(kind, done, total);
      var preview = total ? (open ? previewBits.join(", ") || (open + " to get") : "Everything is done") : (info._missing && info._missing[m.id] ? "Not found" : "Empty");
      var pct = total ? Math.round(done / total * 100) : 0;
      var isShared = shared.indexOf(m.id) >= 0;
      html +=
        '<div class="lswipe" data-id="' + esc(m.id) + '"><button type="button" class="lswipe-act" aria-label="Archive: ' + esc(title) + '">Archive</button>' +
        '<a class="lcard dt-cell" draggable="false" href="/?l=' + esc(m.id) + '" data-id="' + esc(m.id) + '">' +
          '<div class="dt-icon" style="background:' + color + '"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + ICONS[kind] + "</svg></div>" +
          '<div class="dt-inner"><div class="dt-body"><div class="dt-line1"><span class="dt-name">' + esc(title) + "</span>" +
          (isShared ? '<span class="dt-shared">Shared</span>' : "") +
          '</div><div class="dt-preview">' + esc(preview) + '</div><div class="list-progress' + (total && done === total ? " done" : "") + '"><span class="list-progress-bar"><i style="width:' + pct + "%;background:" + (total && done === total ? "#34A873" : color) + '"></i></span><span class="list-progress-count">' + done + " of " + total + " done</span></div></div>" +
          '<svg class="dt-chev" width="8" height="14" viewBox="0 0 8 14" fill="none"><path d="m1.5 1.5 5 5.5-5 5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div></a></div>';
    });
    if (!html) {
      html = '<div class="dt-empty">' + (searchQ ? "No lists match that search." : "No lists yet. Tap New list, or use the microphone.") + "</div>";
    }
    $("dtLists").innerHTML = html;

    var archCount = mine().filter(function (m) { return archived.indexOf(m.id) >= 0; }).length;
    var util = "";
    if (document.querySelector("#mkt .chip2")) {
      util += '<button type="button" class="dt-util" id="dtTemplates"><span class="dt-uicon" style="background:#FDEBE3;color:#E4572E"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg></span><span>Start from a template</span><svg class="dt-chev" width="8" height="14" viewBox="0 0 8 14" fill="none"><path d="m1.5 1.5 5 5.5-5 5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>';
    }
    util += '<button type="button" class="dt-util" id="dtArchived"><span class="dt-uicon" style="background:#f2ede6;color:#756d62"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/></svg></span><span>Archived</span><span class="dt-uvalue">' + archCount + '</span><svg class="dt-chev" width="8" height="14" viewBox="0 0 8 14" fill="none"><path d="m1.5 1.5 5 5.5-5 5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>';
    $("dtUtility").innerHTML = util;
    var tpl = $("dtTemplates");
    if (tpl) tpl.onclick = openTemplates;
    $("dtArchived").onclick = function () {
      var toggle = $("archivedToggle");
      var section = $("archivedSection");
      if (section) section.classList.remove("hidden");
      if (toggle && toggle.getAttribute("aria-expanded") !== "true") toggle.click();
      if (section) section.scrollIntoView({ block: "nearest" });
    };
    paintReminder();
  }

  function paintReminder() {
    var card = $("dtReminder");
    if (!card) return;
    var now = Date.now();
    var next = reminders().filter(function (r) { return r.at > now; }).sort(function (a, b) { return a.at - b.at; })[0];
    if (!next) { card.hidden = true; return; }
    card.hidden = false;
    card.setAttribute("data-id", next.listId);
    card.innerHTML =
      '<span class="dt-bell"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/></svg></span>' +
      '<span class="dt-rem-copy"><span class="dt-rem-top">Reminder · ' + esc(fmtWhen(next.at)) + '</span><span class="dt-rem-title">' + esc(next.text) + "</span></span>" +
      '<svg class="dt-chev" width="8" height="14" viewBox="0 0 8 14" fill="none"><path d="m1.5 1.5 5 5.5-5 5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  }

  function sheet(html) {
    var scrim = $("scrim"), box = $("sheet");
    if (!scrim || !box) return;
    box.innerHTML = html;
    scrim.classList.remove("hidden");
  }
  function closeSheet() {
    var scrim = $("scrim");
    if (scrim) scrim.classList.add("hidden");
  }

  function openTemplates() {
    var chips = document.querySelectorAll("#mkt .chip2");
    var html = '<h3>Start from a template</h3><div class="dt-tpls">';
    Array.prototype.forEach.call(chips, function (a) {
      html += '<a class="dt-tpl" href="' + esc(a.getAttribute("href")) + '">' + a.innerHTML + "</a>";
    });
    html += '</div><div class="row"><button class="btn" data-dt="close">Close</button></div>';
    sheet(html);
  }

  function notifyState() {
    var LN = plugin("LocalNotifications");
    if (!LN || !LN.checkPermissions) return Promise.resolve("off");
    return LN.checkPermissions().then(function (s) {
      return s && s.display === "granted" ? "on" : "off";
    }).catch(function () { return "off"; });
  }

  function openMenu() {
    notifyState().then(function (state) {
      sheet(
        '<h3>Settings</h3>' +
        '<button type="button" class="mrow" data-dt="lang">Language</button>' +
        '<button type="button" class="mrow" data-dt="theme">Theme</button>' +
        '<button type="button" class="mrow" data-dt="notify">Notifications: ' + (state === "on" ? "On" : "Off") + "</button>" +
        '<button type="button" class="mrow" data-dt="privacy">Privacy</button>' +
        '<div class="row"><button class="btn" data-dt="close">Close</button></div>'
      );
    });
  }

  function openSettings() {
    var S = plugin("DashTickSettings");
    if (S && S.openNotificationSettings) return S.openNotificationSettings();
    if (cap() && cap().getPlatform && cap().getPlatform() === "ios") location.href = "app-settings:";
    return Promise.resolve();
  }

  function showExplain() {
    return new Promise(function (resolve) {
      sheet(
        '<h3 id="dtNotifyTitle">Turn on notifications?</h3>' +
        '<p class="hint">DashTick can remind you on this phone when an item is due. Reminders stay on this device. They are not sent by WhatsApp.</p>' +
        '<div class="row"><button class="btn" data-dt="later">Not now</button><button class="btn pri" data-dt="allow">Continue</button></div>'
      );
      $("sheet").onclick = function (e) {
        var b = e.target.closest("button");
        if (!b) return;
        var a = b.getAttribute("data-dt");
        if (a === "allow" || a === "later") {
          $("sheet").onclick = null;
          try { localStorage.setItem(EXPLAIN_KEY, "1"); } catch (err) {}
          closeSheet();
          resolve(a === "allow");
        }
      };
    });
  }

  function showOff() {
    sheet(
      '<h3>Notifications are off</h3>' +
      '<p class="hint">DashTick can’t show this reminder until notifications are allowed for the app.</p>' +
      '<div class="row"><button class="btn" data-dt="close">Not now</button><button class="btn pri" data-dt="settings">Open settings</button></div>'
    );
  }

  function ensureNotify() {
    var explained = false;
    try { explained = localStorage.getItem(EXPLAIN_KEY) === "1"; } catch (e) {}
    var start = explained ? Promise.resolve(true) : showExplain();
    return start.then(function (ok) {
      if (!ok) return false;
      var LN = plugin("LocalNotifications");
      if (!LN) return false;
      return LN.checkPermissions().then(function (s) {
        if (s && s.display === "granted") return true;
        return LN.requestPermissions().then(function (r) { return r && r.display === "granted"; });
      }).then(function (granted) {
        if (!granted) showOff();
        return granted;
      });
    });
  }

  function cancelNote(listId, itemId) {
    var LN = plugin("LocalNotifications");
    var id = noteId(listId, itemId);
    saveReminders(reminders().filter(function (r) { return !(r.listId === listId && r.itemId === itemId); }));
    if (LN && LN.cancel) LN.cancel({ notifications: [{ id: id }] }).catch(function () {});
    paintReminder();
    paintBells();
  }

  function scheduleNote(row) {
    var LN = plugin("LocalNotifications");
    if (!LN) return Promise.reject(new Error("Notifications unavailable"));
    var id = noteId(row.listId, row.itemId);
    return LN.schedule({
      notifications: [{
        id: id,
        title: row.listTitle || "DashTick",
        body: row.text,
        schedule: { at: new Date(row.at), allowWhileIdle: true },
        extra: { listId: row.listId, itemId: row.itemId }
      }]
    }).then(function () {
      var rows = reminders().filter(function (r) { return !(r.listId === row.listId && r.itemId === row.itemId); });
      rows.push(row);
      saveReminders(rows);
      paintReminder();
      paintBells();
    });
  }

  function localAt(listId, itemId) {
    var row = reminders().filter(function (r) { return r.listId === listId && r.itemId === itemId && r.at > Date.now(); })[0];
    return row ? row.at : 0;
  }

  function paintBells() {
    var listId = currentListId();
    if (!listId) return;
    Array.prototype.forEach.call(document.querySelectorAll("#items .it"), function (row) {
      var id = row.getAttribute("data-id");
      var btn = row.querySelector(".rbtn");
      if (!btn) {
        if (row.classList.contains("s")) return;
        btn = document.createElement("button");
        btn.className = "rbtn";
        btn.type = "button";
        btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="bl" d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 1.8H4.4z"/><path d="M10 20.6a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor"/></svg>';
        var del = row.querySelector(".del");
        row.insertBefore(btn, del);
      }
      var at = localAt(listId, id);
      btn.classList.toggle("on", !!at);
      btn.setAttribute("aria-pressed", at ? "true" : "false");
      btn.setAttribute("aria-label", at ? "Reminder set for " + fmtWhen(at) : "Remind me");
      btn.title = at ? "Reminder: " + fmtWhen(at) : "Remind me";
    });
  }

  function currentListId() {
    try { return new URLSearchParams(location.search).get("l") || ""; } catch (e) { return ""; }
  }

  function openNativeRem(itemId) {
    var row = document.querySelector('#items .it[data-id="' + itemId + '"]');
    var text = row ? ((row.querySelector(".nm") || {}).textContent || "Item") : "Item";
    var listId = currentListId();
    var titleEl = $("ttl");
    var listTitle = titleEl ? titleEl.textContent.replace(/^\S+\s/, "") : "List";
    var at = localAt(listId, itemId);
    var def = at || Date.now() + 36e5;
    function localValue(t) {
      var d = new Date(t), p = function (x) { return (x < 10 ? "0" : "") + x; };
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
    }
    sheet(
      '<h3>Remind me about “' + esc(text) + '”</h3>' +
      '<p class="hint">This reminder appears as a notification on this phone.</p>' +
      (at ? '<p class="remwhen">Reminder set for ' + esc(fmtWhen(at)) + "</p>" : "") +
      '<input id="dtRemT" class="remin" type="datetime-local" value="' + localValue(def) + '">' +
      '<div class="remerr" id="dtRemErr" role="alert"></div>' +
      '<div class="row">' + (at ? '<button class="btn dng" data-dt="cancel">Cancel reminder</button>' : '<button class="btn" data-dt="close">Not now</button>') +
      '<button class="btn pri" data-dt="save">' + (at ? "Update" : "Set reminder") + "</button></div>"
    );
    $("sheet").onclick = function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var a = b.getAttribute("data-dt");
      if (a === "close") { $("sheet").onclick = null; closeSheet(); return; }
      if (a === "cancel") {
        $("sheet").onclick = null;
        cancelNote(listId, itemId);
        closeSheet();
        return;
      }
      if (a !== "save") return;
      var v = $("dtRemT").value;
      var t = v ? new Date(v).getTime() : NaN;
      if (!(t > Date.now() + 30000)) {
        $("dtRemErr").textContent = "Pick a time in the future.";
        return;
      }
      b.disabled = true;
      ensureNotify().then(function (ok) {
        if (!ok) { b.disabled = false; return; }
        var LN = plugin("LocalNotifications");
        var exact = LN && LN.checkExactNotificationSetting ? LN.checkExactNotificationSetting() : Promise.resolve({ exact_alarm: "granted" });
        return exact.then(function (st) {
          if (st && st.exact_alarm && st.exact_alarm !== "granted" && LN.changeExactNotificationSetting) {
            return LN.changeExactNotificationSetting();
          }
        }).then(function () {
          return scheduleNote({ listId: listId, itemId: itemId, text: text, listTitle: listTitle, at: t });
        }).then(function () {
          $("sheet").onclick = null;
          closeSheet();
        });
      }).catch(function () {
        b.disabled = false;
        if ($("dtRemErr")) $("dtRemErr").textContent = "Couldn’t set that reminder. Try again.";
      });
    };
  }

  function pruneReminders() {
    var listId = currentListId();
    if (!listId || !$("items")) return;
    var live = {};
    Array.prototype.forEach.call(document.querySelectorAll("#items .it"), function (row) {
      live[row.getAttribute("data-id")] = 1;
    });
    if (!Object.keys(live).length && /Loading/.test($("items").textContent || "")) return;
    reminders().filter(function (r) { return r.listId === listId && !live[r.itemId]; }).forEach(function (r) {
      cancelNote(r.listId, r.itemId);
    });
  }

  function setHomeBusy(on, label) {
    homeBusy = !!on;
    var mic = $("dtHomeMic");
    var status = $("dtVoiceStatus");
    var hint = $("dtHint");
    if (!mic) return;
    mic.classList.toggle("busy", homeBusy);
    mic.setAttribute("aria-busy", homeBusy ? "true" : "false");
    if (status) {
      status.hidden = !homeBusy && !homeRecording;
      status.textContent = label || "";
    }
    if (hint) hint.textContent = homeBusy ? (label || "Adding to your list…") : (homeRecording ? "Listening… tap to send" : "Tap the microphone and say what you need");
  }

  function pickType() {
    if (!window.MediaRecorder) return null;
    var c = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus", "audio/aac"];
    for (var i = 0; i < c.length; i++) {
      try { if (MediaRecorder.isTypeSupported(c[i])) return c[i]; } catch (e) {}
    }
    return "";
  }

  function splitItems(s) {
    return String(s || "").replace(/\band\b/gi, ",").split(/,|،/).map(function (x) {
      return x.replace(/^(add|buy|get|pick up)\s+/i, "").trim();
    }).filter(Boolean);
  }
  function parseSpeech(transcript) {
    var t = String(transcript || "").trim();
    var m = t.match(/^(?:(?:create|make|start|new)\s+(?:a\s+)?(?:list\s+(?:called|named)\s+)?)?(.{1,40}?)\s*[:\-–]\s*(.+)$/i);
    if (m) return { title: m[1].replace(/^(a|the)\s+/i, "").trim(), items: splitItems(m[2]) };
    var k = t.match(/^(groceries|grocery list|packing|chores|to-?dos?|party|moving|baby supplies)\b[:\s,-]*/i);
    if (k) return { title: k[1].replace(/ list$/i, ""), items: splitItems(t.slice(k[0].length)) };
    return { title: "", items: splitItems(t) };
  }

  function postJson(path, body) {
    return fetch(apiBase() + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Request failed"); return j; }); });
  }

  function finishVoice(blob, type) {
    setHomeBusy(true, "Adding to your list…");
    var createdId = "";
    postJson("/lists", { title: "My checklist", emoji: "✅" }).then(function (created) {
      createdId = created.id;
      return fetch(apiBase() + "/lists/" + created.id + "/voice?c=" + encodeURIComponent(cid()), {
        method: "POST",
        headers: { "Content-Type": type || "audio/webm" },
        body: blob
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Voice failed"); return j; }); });
    }).then(function (voice) {
      var parsed = parseSpeech(voice.transcript || "");
      var list = voice.list || { id: createdId, items: [], title: "My checklist" };
      var ops = [];
      if (parsed.title) ops.push({ op: "rename", title: parsed.title.slice(0, 60), emoji: "✅" });
      var have = {};
      (list.items || []).forEach(function (i) { have[String(i.text || "").toLowerCase()] = 1; });
      parsed.items.forEach(function (text) {
        if (!have[text.toLowerCase()]) ops.push({ op: "add", text: text });
      });
      if (!ops.length) return list;
      return postJson("/lists/" + createdId + "/ops?c=" + encodeURIComponent(cid()), { ops: ops }).then(function (r) { return r.list || list; });
    }).then(function (list) {
      setHomeBusy(false);
      location.href = "/?l=" + (list.id || createdId);
    }).catch(function () {
      setHomeBusy(false, "");
      var status = $("dtVoiceStatus");
      if (status) {
        status.hidden = false;
        status.textContent = "Couldn’t update the list from that recording. Try again.";
      }
      var hint = $("dtHint");
      if (hint) hint.textContent = "Couldn’t update the list from that recording. Try again.";
    });
  }

  function stopHomeRec() {
    if (!homeRecording) return;
    homeRecording = false;
    var mic = $("dtHomeMic");
    if (mic) mic.classList.remove("rec");
    setHomeBusy(true, "Adding to your list…");
    try { homeRec.stop(); } catch (e) { onHomeStopped(); }
  }
  function onHomeStopped() {
    var dur = Date.now() - homeT0;
    var type = (homeRec && homeRec.mimeType) || (homeChunks[0] && homeChunks[0].type) || "audio/webm";
    var blob = new Blob(homeChunks, { type: type });
    homeChunks = [];
    if (homeStream) { homeStream.getTracks().forEach(function (t) { t.stop(); }); homeStream = null; }
    if (dur < 600 || blob.size < 1500) {
      setHomeBusy(false);
      var hint = $("dtHint");
      if (hint) hint.textContent = "Too short — tap and speak";
      return;
    }
    finishVoice(blob, String(type).split(";")[0]);
  }
  function startHomeRec() {
    if (homeBusy || homeRecording) return;
    var type = pickType();
    if (type === null || !navigator.mediaDevices) {
      $("dtHint").textContent = "Voice isn’t available. Tap New list instead.";
      return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      homeStream = stream;
      homeChunks = [];
      homeRec = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
      homeRec.ondataavailable = function (e) { if (e.data && e.data.size) homeChunks.push(e.data); };
      homeRec.onstop = onHomeStopped;
      homeRec.start(250);
      homeRecording = true;
      homeT0 = Date.now();
      $("dtHomeMic").classList.add("rec");
      setHomeBusy(false);
      $("dtHint").textContent = "Listening… tap to send";
      setTimeout(function () { if (homeRecording) stopHomeRec(); }, 30000);
    }).catch(function () {
      $("dtHint").textContent = "Microphone blocked. Allow mic access, or tap New list.";
    });
  }
  function wireHomeMic() {
    var mic = $("dtHomeMic");
    mic.addEventListener("click", function () {
      if (homeBusy) return;
      if (homeRecording) stopHomeRec();
      else startHomeRec();
    });
  }

  function keyboardFix() {
    var Keyboard = plugin("Keyboard");
    function show(h) {
      document.documentElement.classList.add("dt-kb");
      document.documentElement.style.setProperty("--kb", (h || 0) + "px");
      var input = $("rnT");
      if (input) setTimeout(function () { input.scrollIntoView({ block: "center", behavior: "smooth" }); }, 60);
    }
    function hide() {
      document.documentElement.classList.remove("dt-kb");
      document.documentElement.style.setProperty("--kb", "0px");
    }
    if (Keyboard && Keyboard.addListener) {
      Keyboard.addListener("keyboardWillShow", function (info) { show(info && info.keyboardHeight); });
      Keyboard.addListener("keyboardDidShow", function (info) { show(info && info.keyboardHeight); });
      Keyboard.addListener("keyboardWillHide", hide);
      Keyboard.addListener("keyboardDidHide", hide);
    }
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", function () {
        var kb = Math.max(0, window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop);
        if (kb > 80) show(kb); else hide();
      });
    }
    var obs = new MutationObserver(function () {
      var input = $("rnT");
      if (input && input.dataset.dtFocus !== "1") {
        input.dataset.dtFocus = "1";
        setTimeout(function () { try { input.focus(); input.select(); } catch (e) {} }, 120);
      }
      paintBells();
      pruneReminders();
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  function bindChrome() {
    document.addEventListener("click", function (e) {
      var rb = e.target.closest && e.target.closest(".rbtn");
      if (rb && $("list") && !$("list").classList.contains("hidden")) {
        e.preventDefault();
        e.stopPropagation();
        var row = rb.closest(".it");
        var id = row && row.getAttribute("data-id");
        if (id && id.indexOf("tmp") !== 0) openNativeRem(id);
        return;
      }
      var dt = e.target.closest && e.target.closest("[data-dt]");
      if (!dt) return;
      var a = dt.getAttribute("data-dt");
      if (a === "close") closeSheet();
      if (a === "settings") openSettings();
      if (a === "lang") { closeSheet(); var b = $("langBtnHome"); if (b) b.click(); }
      if (a === "theme") { closeSheet(); var t = $("themeBtnHome"); if (t) t.click(); }
      if (a === "privacy") { closeSheet(); location.href = "privacy.html"; }
      if (a === "notify") {
        notifyState().then(function (state) {
          if (state === "on") openMenu();
          else showOff();
        });
      }
    }, true);

    document.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("#shareBtn")) {
        var id = currentListId();
        if (id) markShared(id);
      }
    });

    var LN = plugin("LocalNotifications");
    if (LN && LN.addListener) {
      LN.addListener("localNotificationActionPerformed", function (ev) {
        var extra = ev && ev.notification && ev.notification.extra;
        var id = extra && extra.listId;
        if (id) location.href = "/?l=" + id;
      });
    }
  }

  function shotMode() {
    try { return new URLSearchParams(location.search).get("dtshot") || window.__dt11Shot || ""; } catch (e) { return window.__dt11Shot || ""; }
  }
  function maybeShot() {
    var mode = shotMode();
    if (mode === "notify") showExplain();
    if (mode === "notifyoff") showOff();
    if (mode === "voice") {
      setHomeBusy(true, "Adding to your list…");
    }
    if (mode === "rename") {
      setTimeout(function () {
        var menu = $("menuBtn");
        if (menu) menu.click();
        setTimeout(function () {
          var btn = document.querySelector('[data-a="rename"]');
          if (btn) btn.click();
        }, 400);
      }, 900);
    }
  }

  function boot() {
    document.documentElement.classList.add("dt-native");
    injectHome();
    bindChrome();
    keyboardFix();
    paintHome();
    var lists = $("myLists");
    if (lists) {
      new MutationObserver(function () {
        if (document.querySelector("#dtLists .lswipe.dragging")) return;
        paintHome();
      }).observe(lists, { childList: true, subtree: true });
    }
    var items = $("items");
    if (items) new MutationObserver(function () { paintBells(); pruneReminders(); }).observe(items, { childList: true, subtree: true });
    fetch("ci-shot.txt", { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (text) {
      window.__dt11Shot = String(text || "").trim();
      maybeShot();
    }).catch(function () { maybeShot(); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
