"""Unit tests for backend/reminders.py with an in-memory table (no AWS, no WhatsApp, no OpenAI)."""
import os, sys, json, time
os.environ['REMINDERS_MODE'] = 'mock'; os.environ.setdefault('AWS_DEFAULT_REGION', 'us-east-1')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
import reminders as R
from botocore.exceptions import ClientError

class FakeTable:
    def __init__(s): s.d = {}
    def put_item(s, Item, **k): s.d[(Item['pk'], Item['sk'])] = dict(Item)
    def get_item(s, Key, **k): it = s.d.get((Key['pk'], Key['sk'])); return {'Item': dict(it)} if it else {}
    def delete_item(s, Key, **k): s.d.pop((Key['pk'], Key['sk']), None)
    def update_item(s, Key, UpdateExpression, ExpressionAttributeValues, ConditionExpression=None, **k):
        it = s.d.setdefault((Key['pk'], Key['sk']), {'pk': Key['pk'], 'sk': Key['sk']})
        if ConditionExpression == 'attribute_not_exists(sentAt)' and 'sentAt' in it:
            raise ClientError({'Error': {'Code': 'ConditionalCheckFailedException'}}, 'UpdateItem')
        if UpdateExpression.startswith('SET sentAt'): it['sentAt'] = ExpressionAttributeValues[':t']
        if UpdateExpression.startswith('ADD tries'): it['tries'] = it.get('tries', 0) + 1
    def query(s, KeyConditionExpression, **k):
        vals = []; ex = KeyConditionExpression.get_expression()
        def walk(e):
            if e['operator'] == 'AND': [walk(v.get_expression()) for v in e['values']]
            else: vals.append((e['operator'], e['values'][0].name, e['values'][1]))
        walk(ex)
        out = [dict(v) for (pk, sk), v in sorted(s.d.items()) if all((op == '=' and (pk if n == 'pk' else sk) == val) or (op == 'begins_with' and (pk if n == 'pk' else sk).startswith(val)) for op, n, val in vals)]
        return {'Items': out}

R.RT = FakeTable(); R._cache[R.SECRET_PARAM] = 'unit-test-secret'; R.ensure_schedule = lambda m: SCHED.add(m); SCHED = set()
LIM = {}
def limit_hit(kind, who):
    mx, win = R.LIMITS[kind]; k = (kind, who); LIM[k] = LIM.get(k, 0) + 1; return LIM[k] > mx
def resp(code, body): return {'statusCode': code, 'body': body}
fails = 0
def ok(c, m):
    global fails; print(('PASS ' if c else 'FAIL ') + m); fails += 0 if c else 1
now = int(time.time() * 1000)
LISTS = {'AAAAAAAAAAAA': {'id': 'AAAAAAAAAAAA', 'title': 'Groceries', 'emoji': '🛒', 'items': [{'id': 'i1', 'text': 'Milk'}, {'id': 'i2', 'text': 'Eggs', 'struck': True}, {'id': 'i3', 'text': 'Bread'}]},
         'BBBBBBBBBBBB': {'id': 'BBBBBBBBBBBB', 'title': 'Hawaii trip', 'emoji': '🌺', 'items': [{'id': 'j1', 'text': 'Passports'}]}}
get_list = lambda l: json.loads(json.dumps(LISTS.get(l))) if l in LISTS else None
H = lambda a, b, ip='1.1.1.1', m='POST': R.handle(m, a, b, {}, ip, get_list, limit_hit, resp)
P1, P2 = '+15550100123', '+919800000042'
ok(R.norm_phone('+1 (555) 010-0123') == P1 and R.norm_phone('0091 98000 00042') == P2 and R.norm_phone('5550100123') == '', 'phone needs a country code')
ok(H('config', {}, m='GET')['body']['mode'] == 'mock', 'config reports mock')
# OTP
r = H('otp', {'phone': P1}); ok(r['statusCode'] == 200 and r['body']['to'] == '•••0123', 'otp sent (masked •••0123)')
box = [v for k, v in R.RT.d.items() if k[0] == 'OUTBOX']; code = box[-1]['text'].split(': ')[1][:6]
ok(box[-1]['to4'] == '0123' and P1 not in json.dumps(box), 'mock outbox keeps only last 4 digits')
ok(H('verify', {'phone': P1, 'code': '000000' if code != '000000' else '111111'})['statusCode'] == 400, 'wrong code rejected')
v = H('verify', {'phone': P1, 'code': code}); tok = v['body'].get('token'); ok(v['statusCode'] == 200 and tok and tok.startswith('v1.'), 'right code -> token')
ok(H('verify', {'phone': P1, 'code': code})['statusCode'] == 400, 'code is single-use')
for _ in range(3): H('otp', {'phone': P2}, ip='2.2.2.2')
ok(H('otp', {'phone': P2}, ip='2.2.2.2')['statusCode'] == 429, '4th code per number per hour -> 429')
R.RT.put_item(Item={'pk': 'OTP#' + P2, 'sk': 'otp', 'h': R._code_hash(P2, '123456'), 'exp': int(time.time()) + 600, 'tries': 0})
for _ in range(5): H('verify', {'phone': P2, 'code': '654321'}, ip='3.3.3.3')
ok(H('verify', {'phone': P2, 'code': '123456'}, ip='3.3.3.3')['statusCode'] == 400, 'locked after 5 wrong tries')
tok2 = R.token_for(P2)
# set / auth
c1, c2 = 'device-one-123', 'device-two-456'
base = {'phone': P1, 'token': tok, 'c': c1, 'l': 'AAAAAAAAAAAA'}
ok(H('set', dict(base, item='i1', at=now + 3600e3, token='v1.bad'))['statusCode'] == 401, 'bad token -> 401')
ok(H('set', dict(base, item='i1', at=now - 1000))['statusCode'] == 400, 'past time rejected')
ok(H('set', dict(base, item='nope', at=now + 3600e3))['statusCode'] == 404, 'unknown item rejected')
due = (now // 60000 + 90) * 60000 + 17000          # 90 minutes ahead, 17 s into the minute
for it in ('i1', 'i2', 'i3'): H('set', dict(base, item=it, at=due))
H('set', {'phone': P1, 'token': tok, 'c': c1, 'l': 'BBBBBBBBBBBB', 'item': 'j1', 'at': due + 20000})   # same minute, other list
H('set', {'phone': P2, 'token': tok2, 'c': c2, 'l': 'AAAAAAAAAAAA', 'item': 'i1', 'at': due})          # other person, same minute
H('set', dict(base, item='i3', at=due + 3600e3)); H('set', dict(base, item='i3', at=due))                 # edit away and back
ok(SCHED == {due // 60000, (due + 3600e3) // 60000}, 'one schedule per due minute (%d)' % len(SCHED))
st = H('state', {'c': c1, 'l': 'AAAAAAAAAAAA'})['body']['reminders']; st2 = H('state', {'c': c2, 'l': 'AAAAAAAAAAAA'})['body']['reminders']
ok(set(st) == {'i1', 'i2', 'i3'} and set(st2) == {'i1'}, 'state is per device (%s / %s)' % (sorted(st), sorted(st2)))
ok(len([k for k in R.RT.d if k[0] == 'DUE#%d' % (due // 60000 + 60)]) == 0, 'edited reminder left no stale row')
# cancel + rename + delete
H('set', dict(base, item='i3', at=due + 7200e3)); ok(H('cancel', dict(base, item='i3'))['body']['cancelled'], 'cancel works')
H('set', dict(base, item='i3', at=due))
LISTS['AAAAAAAAAAAA']['items'][0]['text'] = 'Oat milk'                                             # rename survives
LISTS['AAAAAAAAAAAA']['items'] = [x for x in LISTS['AAAAAAAAAAAA']['items'] if x['id'] != 'i3']    # delete cancels
before = len([k for k in R.RT.d if k[0] == 'OUTBOX'])
res = R.fire(due // 60000, lambda ids: {i: get_list(i) for i in ids if get_list(i)}, log=lambda *a: None)
msgs = [v for k, v in R.RT.d.items() if k[0] == 'OUTBOX' and 'DashTick reminder' in v['text']]
ok(res['sent'] == 2 and len(msgs) == 2, 'combined: 2 messages for 2 numbers (got %d)' % len(msgs))
m1 = next(m['text'] for m in msgs if m['to4'] == '0123')
print('---\n' + m1 + '\n---')
ok('Oat milk' in m1 and 'Eggs (already checked off)' in m1 and 'Bread' not in m1, 'rename kept, checked kept + labelled, deleted item dropped')
ok(m1.index('Groceries') < m1.index('Hawaii trip') and m1.count('http://localhost:8000/?l=') == 2, 'grouped by list with each list link')
ok(R.fire(due // 60000, lambda ids: {i: get_list(i) for i in ids}, log=lambda *a: None)['sent'] == 0, 'second fire sends nothing (idempotent)')
ok(H('state', {'c': c1, 'l': 'AAAAAAAAAAAA'})['body']['reminders'] == {}, 'bell clears after sending')
R.MODE = 'live'; n0 = len([k for k in R.RT.d if k[0] == 'OUTBOX']); R.send_whatsapp('+15550109999', 'sink test')
ok(len([k for k in R.RT.d if k[0] == 'OUTBOX']) == n0 + 1, 'live mode: +1 555-010x test numbers still go to the mock outbox (never WhatsApp)')
R.MODE = 'off'; ok(H('config', {}, m='GET')['statusCode'] == 404, 'flag off -> endpoints 404')
print('FAILS', fails); sys.exit(1 if fails else 0)
