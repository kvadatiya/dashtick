"""DashTick WhatsApp reminders (feature-flagged).
REMINDERS_MODE: off (default; endpoints 404) | mock (everything real except WhatsApp: messages go to an OUTBOX row) | live.
Routes (all under the existing /lists/{proxy+} API routes):
  GET  /lists/_rem/config                         -> {mode}
  POST /lists/_rem/otp     {phone, c}             -> WhatsApp a 6-digit code to the number (ownership check)
  POST /lists/_rem/verify  {phone, code}          -> {token}  (HMAC of the phone; the device keeps phone+token in localStorage)
  POST /lists/_rem/set     {phone, token, c, l, item, at}   at = epoch ms (client's local wall time already converted)
  POST /lists/_rem/cancel  {phone, token, c, l, item}
  POST /lists/_rem/state   {c, l}                  -> {reminders: {itemId: at}} for THIS device only
Scheduler: one EventBridge Scheduler one-shot schedule per due minute (dl-rem-<minute>, auto-deletes after it runs),
invoking this Lambda with {"remFire": <minute>}. All reminders due that minute for the same phone go out as ONE message.
Storage (table REM_TABLE, default dashtick-reminders, pk/sk, TTL attr 'ttl'):
  DUE#<minute> / <phone>#<listId>#<itemId>#<dev>   the only place a full number is stored at rest
  DEV#<dev>    / <listId>#<itemId>                  device's view (no phone)   dev = sha256(tl_cid)[:24]
  OTP#<phone>  / otp                                code hash, expiry, tries (10 min TTL)
  OUTBOX       / <ts>#<rand>                        mock mode only: masked number + text (2-day TTL)
Logs only ever show the last 4 digits of a number."""
import base64, hashlib, hmac, json, os, re, secrets, time, urllib.request, urllib.error
import boto3
from botocore.exceptions import ClientError

MODE = os.environ.get('REMINDERS_MODE', 'off').strip().lower()
SITE = os.environ.get('SITE_URL', 'http://localhost:8000').rstrip('/')
RT = boto3.resource('dynamodb').Table(os.environ.get('REM_TABLE', 'dashtick-reminders'))
FN_ARN = os.environ.get('REM_FN_ARN', '')
SCHED_ROLE = os.environ.get('REM_SCHED_ROLE', '')
SECRET_PARAM = os.environ.get('REM_SECRET_PARAM', '/dashtick/rem-secret')
WA_TOKEN_PARAM = os.environ.get('WASENDER_TOKEN_PARAM', '/dashtick/wasender-token')  # live mode only
WA_URL = 'https://www.wasenderapi.com/api/send-message'
MAX_PENDING_PER_DEVICE = 50
TEST_SINK = '+1555010'   # reserved fictional +1 555-010x numbers: ALWAYS mock, even in live mode (automated tests use only these)
OPEN = os.environ.get('REMINDERS_OPEN', '0') == '1'   # 1 = bell for everyone; 0 = only with ?rem=1 preview
MAX_AHEAD_MS = 366 * 86400 * 1000
LIMITS = {'rem_otp_phone': (3, 3600), 'rem_otp_ip': (10, 3600), 'rem_otp_global': (200, 86400),
          'rem_verify_ip': (30, 3600), 'rem_set_ip': (200, 3600), 'rem_send_phone': (24, 86400)}
_cache = {}


def _param(name):
    if name == SECRET_PARAM and os.environ.get('REM_SECRET'):
        return os.environ['REM_SECRET']
    if name == WA_TOKEN_PARAM and os.environ.get('WASENDER_TOKEN'):
        return os.environ['WASENDER_TOKEN']
    if name not in _cache:
        _cache[name] = boto3.client('ssm').get_parameter(Name=name, WithDecryption=True)['Parameter']['Value']
    return _cache[name]


def norm_phone(s):
    s = str(s or '').strip()
    if s.startswith('00'): s = '+' + s[2:]
    if not s.startswith('+'): return ''
    d = re.sub(r'\D', '', s)
    return '+' + d if 8 <= len(d) <= 15 and d[0] != '0' else ''


def mask(p):
    return '•••' + str(p or '')[-4:]


def dev_of(c):
    c = str(c or '')
    return hashlib.sha256(('dl-dev|' + c).encode()).hexdigest()[:24] if re.match(r'^[A-Za-z0-9-]{8,40}$', c) else ''


def token_for(phone):
    mac = hmac.new(_param(SECRET_PARAM).encode(), ('v1|' + phone).encode(), hashlib.sha256).digest()
    return 'v1.' + base64.urlsafe_b64encode(mac).decode().rstrip('=')[:32]


def token_ok(phone, tok):
    return bool(phone) and isinstance(tok, str) and hmac.compare_digest(token_for(phone), tok)


def _code_hash(phone, code):
    return hmac.new(_param(SECRET_PARAM).encode(), ('otp|' + phone + '|' + code).encode(), hashlib.sha256).hexdigest()


class SendError(Exception):
    def __init__(self, status, body=''):
        self.status, self.body = status, body or ''
        super().__init__(f'HTTP {status}')


def send_whatsapp(phone, text):
    if MODE == 'live' and not phone.startswith(TEST_SINK):
        req = urllib.request.Request(WA_URL, data=json.dumps({'to': phone, 'text': text}).encode(), method='POST',
                                     headers={'content-type': 'application/json', 'accept': 'application/json', 'user-agent': 'DashTick-reminders/1.0', 'authorization': 'Bearer ' + _param(WA_TOKEN_PARAM)})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return {'status': r.status}
        except urllib.error.HTTPError as e:
            raise SendError(e.code, re.sub(r'\+?\d{8,15}', '***', e.read().decode('utf-8', 'replace'))[:400])
    # mock: never leaves AWS
    RT.put_item(Item={'pk': 'OUTBOX', 'sk': f'{int(time.time()*1000)}#{secrets.token_hex(3)}', 'to4': phone[-4:],
                      'text': text, 'ttl': int(time.time()) + 2 * 86400})
    return {'status': 'mock'}


def ensure_schedule(minute):
    """One-shot schedule for this due minute; harmless if it already exists or ends up with nothing to send."""
    iso = time.strftime('%Y-%m-%dT%H:%M:00', time.gmtime(minute * 60))
    try:
        boto3.client('scheduler').create_schedule(
            Name=f'dl-rem-{minute}', ScheduleExpression=f'at({iso})', ScheduleExpressionTimezone='UTC',
            FlexibleTimeWindow={'Mode': 'OFF'}, ActionAfterCompletion='DELETE', State='ENABLED',
            Target={'Arn': FN_ARN, 'RoleArn': SCHED_ROLE, 'Input': json.dumps({'remFire': minute}),
                    'RetryPolicy': {'MaximumRetryAttempts': 3, 'MaximumEventAgeInSeconds': 900}})
    except ClientError as e:
        if e.response['Error']['Code'] != 'ConflictException':
            raise


def _dev_rows(dev, lid=None):
    kw = {'KeyConditionExpression': boto3.dynamodb.conditions.Key('pk').eq('DEV#' + dev)}
    if lid: kw['KeyConditionExpression'] &= boto3.dynamodb.conditions.Key('sk').begins_with(lid + '#')
    out, lek = [], None
    while True:
        if lek: kw['ExclusiveStartKey'] = lek
        r = RT.query(**kw); out += r.get('Items', []); lek = r.get('LastEvaluatedKey')
        if not lek: return out


def _drop(dev, lid, item):
    old = RT.get_item(Key={'pk': 'DEV#' + dev, 'sk': f'{lid}#{item}'}).get('Item')
    if old:
        RT.delete_item(Key={'pk': f"DUE#{int(old['minute'])}", 'sk': old['duesk']})
        RT.delete_item(Key={'pk': 'DEV#' + dev, 'sk': f'{lid}#{item}'})
    return old


def fmt_message(groups):
    """groups: [(title, emoji, lid, [(text, struck)])] -> one WhatsApp text."""
    lines = ['⏰ DashTick reminder']
    for title, emoji, lid, items in groups:
        lines += ['', f"{(emoji + ' ') if emoji else ''}*{title or 'List'}*"]
        lines += [f"• {t}{' (already checked off)' if s else ''}" for t, s in items]
        lines.append(f'{SITE}/?l={lid}')
    lines += ['', 'You set this reminder on DashTick. Tap the bell next to an item to change or cancel it.']
    return '\n'.join(lines)


def fire(minute, get_lists, log=print):
    """Send everything due in this minute: one message per phone, grouped by list. Idempotent (rows are claimed)."""
    rows, lek = [], None
    while True:
        kw = {'KeyConditionExpression': boto3.dynamodb.conditions.Key('pk').eq(f'DUE#{int(minute)}')}
        if lek: kw['ExclusiveStartKey'] = lek
        r = RT.query(**kw); rows += r.get('Items', []); lek = r.get('LastEvaluatedKey')
        if not lek: break
    rows = [x for x in rows if not x.get('sentAt')]
    if not rows:
        log(json.dumps({'rem_fire': minute, 'due': 0})); return {'sent': 0}
    lists = get_lists(sorted({x['l'] for x in rows}))
    by_phone = {}
    for x in rows:
        by_phone.setdefault(x['phone'], []).append(x)
    sent = skipped = failed = 0
    for phone, rs in by_phone.items():
        claimed = []
        for x in rs:
            try:
                RT.update_item(Key={'pk': x['pk'], 'sk': x['sk']}, UpdateExpression='SET sentAt = :t',
                               ConditionExpression='attribute_not_exists(sentAt)', ExpressionAttributeValues={':t': int(time.time())})
                claimed.append(x)
            except ClientError as e:
                if e.response['Error']['Code'] != 'ConditionalCheckFailedException': raise
        groups, order = {}, []
        claimed.sort(key=lambda x: (int(x.get('at', 0)), x['l']))   # lists in order of their first due item, items by time
        for x in claimed:
            lst = lists.get(x['l'])
            it = next((i for i in (lst or {}).get('items', []) if i.get('id') == x['item']), None) if lst else None
            if not it:                       # item (or list) deleted -> reminder cancelled
                skipped += 1; continue
            if x['l'] not in groups:
                groups[x['l']] = (lst.get('title', ''), lst.get('emoji', ''), x['l'], []); order.append(x['l'])
            groups[x['l']][3].append((it.get('text', ''), bool(it.get('struck'))))
        for x in claimed:   # claimed rows are done either way: drop the device view and the row holding the number
            RT.delete_item(Key={'pk': 'DEV#' + x['dev'], 'sk': f"{x['l']}#{x['item']}"})
            RT.delete_item(Key={'pk': x['pk'], 'sk': x['sk']})
        if not groups: continue
        msg = fmt_message([groups[k] for k in order])
        try:
            if _limit and _limit('rem_send_phone', hashlib.sha256(phone.encode()).hexdigest()[:16]):
                log(json.dumps({'rem_send': 'capped', 'to': mask(phone)})); failed += 1; continue
            send_whatsapp(phone, msg); sent += 1
            log(json.dumps({'rem_send': 'mock' if (MODE != 'live' or phone.startswith(TEST_SINK)) else 'live', 'to': mask(phone), 'items': sum(len(g[3]) for g in groups.values()), 'lists': len(groups)}))
        except Exception as e:
            failed += 1
            log(json.dumps({'rem_send': 'error', 'to': mask(phone), 'err': str(e)[:120]}))
    return {'sent': sent, 'skipped': skipped, 'failed': failed}


_limit = None


def handle(method, action, b, qs, ip, get_list, limit_hit, resp):
    """HTTP entry. Returns a Lambda proxy response."""
    global _limit
    _limit = limit_hit
    if MODE not in ('mock', 'live'):
        return resp(404, {'error': 'not found'})
    if method == 'GET' and action == 'config':
        return resp(200, {'mode': MODE, 'open': OPEN})
    if method != 'POST':
        return resp(404, {'error': 'not found'})
    phone = norm_phone(b.get('phone'))
    if action == 'otp':
        if not phone:
            return resp(400, {'error': 'Enter your WhatsApp number with the country code, e.g. +1 206 555 0123.'})
        ph = hashlib.sha256(phone.encode()).hexdigest()[:16]
        if limit_hit('rem_otp_ip', ip) or limit_hit('rem_otp_phone', ph) or limit_hit('rem_otp_global', 'all'):
            return resp(429, {'error': 'Too many codes for now. Please try again later.'})
        code = f'{secrets.randbelow(1000000):06d}'
        RT.put_item(Item={'pk': 'OTP#' + phone, 'sk': 'otp', 'h': _code_hash(phone, code), 'exp': int(time.time()) + 600,
                          'tries': 0, 'ttl': int(time.time()) + 900})
        try:
            send_whatsapp(phone, f'Your DashTick code: {code}\nIt expires in 10 minutes. If you did not ask for it, ignore this message.')
        except SendError as e:
            RT.delete_item(Key={'pk': 'OTP#' + phone, 'sk': 'otp'})
            print(json.dumps({'rem_otp': 'error', 'to': mask(phone), 'status': e.status, 'body': e.body[:200]}))
            if e.status == 422 or 'exist' in e.body.lower() or 'not on whatsapp' in e.body.lower():
                return resp(400, {'error': "We couldn't reach this number on WhatsApp. Check the number and country code.", 'code': 'not_on_whatsapp'})
            return resp(502, {'error': "Couldn't send the code right now. Please try again."})
        print(json.dumps({'rem_otp': 'mock' if (MODE != 'live' or phone.startswith(TEST_SINK)) else 'live', 'to': mask(phone)}))
        return resp(200, {'ok': True, 'to': mask(phone)})
    if action == 'verify':
        if limit_hit('rem_verify_ip', ip):
            return resp(429, {'error': 'Too many tries. Please wait a bit.'})
        code = re.sub(r'\D', '', str(b.get('code') or ''))
        row = RT.get_item(Key={'pk': 'OTP#' + phone, 'sk': 'otp'}).get('Item') if phone else None
        if not row or time.time() > int(row['exp']) or int(row.get('tries', 0)) >= 5:
            return resp(400, {'error': 'That code expired. Ask for a new one.', 'code': 'expired'})
        if not (len(code) == 6 and hmac.compare_digest(row['h'], _code_hash(phone, code))):
            RT.update_item(Key={'pk': 'OTP#' + phone, 'sk': 'otp'}, UpdateExpression='ADD tries :one', ExpressionAttributeValues={':one': 1})
            return resp(400, {'error': 'Wrong code. Try again.', 'code': 'wrong'})
        RT.delete_item(Key={'pk': 'OTP#' + phone, 'sk': 'otp'})
        print(json.dumps({'rem_verify': 'ok', 'to': mask(phone)}))
        return resp(200, {'token': token_for(phone), 'to': mask(phone)})
    dev = dev_of(b.get('c'))
    lid = str(b.get('l') or '')
    if not dev or not re.match(r'^[A-Za-z0-9]{12}$', lid):
        return resp(400, {'error': 'bad request'})
    if action == 'state':
        rows = _dev_rows(dev, lid)
        return resp(200, {'reminders': {r['sk'].split('#', 1)[1]: int(r['at']) for r in rows}, 'now': int(time.time() * 1000)})
    if not token_ok(phone, b.get('token')):
        return resp(401, {'error': 'Please confirm your WhatsApp number again.', 'code': 'verify'})
    item = str(b.get('item') or '')
    if not re.match(r'^[A-Za-z0-9_-]{1,40}$', item):
        return resp(400, {'error': 'bad item'})
    if action == 'cancel':
        old = _drop(dev, lid, item)
        return resp(200, {'ok': True, 'cancelled': bool(old)})
    if action == 'set':
        if limit_hit('rem_set_ip', ip):
            return resp(429, {'error': 'Slow down a little.'})
        try: at = int(b.get('at'))
        except (TypeError, ValueError): return resp(400, {'error': 'Pick a date and time.'})
        now = int(time.time() * 1000)
        if at < now + 60 * 1000:
            return resp(400, {'error': 'Pick a time at least a minute from now.', 'code': 'past'})
        if at > now + MAX_AHEAD_MS:
            return resp(400, {'error': 'Pick a time within the next year.'})
        lst = get_list(lid)
        if not lst or not any(i.get('id') == item for i in lst.get('items', [])):
            return resp(404, {'error': 'That item is gone.'})
        if len(_dev_rows(dev)) >= MAX_PENDING_PER_DEVICE and not RT.get_item(Key={'pk': 'DEV#' + dev, 'sk': f'{lid}#{item}'}).get('Item'):
            return resp(429, {'error': f'You can have up to {MAX_PENDING_PER_DEVICE} reminders at a time.'})
        minute = at // 60000
        ensure_schedule(minute)
        _drop(dev, lid, item)
        duesk = f'{phone}#{lid}#{item}#{dev}'
        ttl = minute * 60 + 7 * 86400
        RT.put_item(Item={'pk': f'DUE#{minute}', 'sk': duesk, 'phone': phone, 'l': lid, 'item': item, 'dev': dev, 'at': at, 'ttl': ttl})
        RT.put_item(Item={'pk': 'DEV#' + dev, 'sk': f'{lid}#{item}', 'minute': minute, 'at': at, 'duesk': duesk, 'ttl': ttl})
        print(json.dumps({'rem_set': MODE, 'to': mask(phone), 'minute': minute}))
        return resp(200, {'ok': True, 'at': minute * 60000})
    return resp(404, {'error': 'not found'})
