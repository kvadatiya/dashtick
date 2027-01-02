// CloudFront Function (viewer-request). build.py fills in the configuration below.
// REDIRECT_HOSTS -> 301 to SITE_HOST. For the app page, the old host's anonymous client id,
// recent list ids and theme are carried in the URL fragment (#tlm=...), which is never sent to servers.
var OLD = {};
var NEW = 'https://example.com';
var PAGES = {};

function handler(event) {
  var request = event.request;
  var host = (request.headers.host && request.headers.host.value || '').toLowerCase();
  var colon = host.indexOf(':');
  if (colon !== -1) host = host.substring(0, colon);
  if (OLD[host]) {
    var oldUri = request.uri || '/';
    var location = NEW + oldUri + qs(request.querystring);
    var personal = false;
    if (oldUri === '/' || oldUri === '/index.html') {
      var ck = request.cookies || {};
      var cid = ck.tl_cid && ck.tl_cid.value || '';
      if (!/^[A-Za-z0-9-]{8,40}$/.test(cid)) cid = '';
      var raw = ck.tl_lists && ck.tl_lists.value || '';
      try { raw = decodeURIComponent(raw); } catch (e) { raw = ''; }
      var ids = raw.split('.').filter(function (x) { return /^[A-Za-z0-9]{12}$/.test(x); }).slice(0, 60);
      var th = ck.tl_theme && ck.tl_theme.value || '';
      if (!/^(auto|light|dark)$/.test(th)) th = '';
      if (cid || ids.length || th) { location += '#tlm=' + cid + '~' + ids.join('.') + '~' + th; personal = true; }
    }
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: {
        'location': { value: location },
        'cache-control': { value: personal ? 'private, no-store' : 'max-age=3600' }
      }
    };
  }
  var uri = request.uri || '/';
  if (uri === '/howto' || uri === '/howto/' || uri === '/how-to/') {
    return { statusCode: 301, statusDescription: 'Moved Permanently', headers: { 'location': { value: '/how-to' + qs(request.querystring) } } };
  }
  // App Links / Universal Links association files, and 12-character shared-list paths.
  if (uri.indexOf('/.well-known/') === 0) return request;
  var list = uri.match(/^\/([A-Za-z0-9]{12})\/?$/);
  if (list) {
    request.uri = '/index.html';
    return request;
  }
  var m = uri.match(/^\/([a-z0-9-]+)(\/?)(index\.html)?$/);
  if (!m || !PAGES[m[1]]) return request;
  if (!m[2]) return { statusCode: 301, statusDescription: 'Moved Permanently', headers: { 'location': { value: '/' + m[1] + '/' + qs(request.querystring) }, 'cache-control': { value: 'max-age=3600' } } };
  request.uri = '/' + m[1] + '/index.html';
  return request;
}
function qs(q) {
  var parts = [], keys = Object.keys(q || {});
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i], item = q[k];
    if (item.multiValue) {
      for (var j = 0; j < item.multiValue.length; j++) parts.push(enc(k, item.multiValue[j].value));
    } else parts.push(enc(k, item.value));
  }
  return parts.length ? '?' + parts.join('&') : '';
}
function enc(k, v) { return encodeURIComponent(k) + (v === undefined || v === '' ? (v === '' ? '=' : '') : '=' + encodeURIComponent(v)); }
