# Server-side unit test: no item is ever stored without a valid category, across all add paths. No network, no OpenAI.
import os, sys, json
os.environ.setdefault('AWS_DEFAULT_REGION', 'us-east-1')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
import handler as H
fails = 0
def ok(c, m):
    global fails
    print(('PASS ' if c else 'FAIL ') + m); fails += (not c)
def valid(l):
    ids = {c['id'] for c in l.get('categories', [])}
    return all(i.get('cat') in ids for i in l['items']) and len(l.get('categories', [])) <= 5
def save(l, f):   # mirrors save_with_retry: mutate, then enforce invariant
    out = f(l); H.enforce_cats(l); return out
L = {'id': 'x' * 12, 'title': 'Groceries', 'items': [], 'categories': []}
# typed add with AI failure -> fallback 'Other'
save(L, lambda l: H.apply_ops(l, [{'op': 'add', 'text': 'Milk'}, {'op': 'add', 'text': 'Apples'}]))
ok(valid(L) and L['categories'][0]['name'] == 'Other' and all(i.get('catFb') for i in L['items']), 'typed add, AI failed -> real "Other" category, flagged catFb')
# typed add with AI plan (sync categorize path in /ops)
texts = ['Bread', 'Cheese']; plan = {'create': [{'ref': 'n1', 'name': 'Bakery'}, {'ref': 'n2', 'name': 'Dairy'}], 'assign': [[0, 'n1'], [1, 'n2']]}
def m(l):
    r = H.apply_ops(l, [{'op': 'add', 'text': t} for t in texts]); nn = {H.norm(i['text']): i['id'] for i in l['items']}
    H.apply_cat_plan(l, plan, [nn[H.norm(t)] for t in texts]); return r
save(L, m); cn = {c['id']: c['name'] for c in L['categories']}
ok(valid(L) and cn[[i for i in L['items'] if i['text'] == 'Bread'][0]['cat']] == 'Bakery', 'typed add with AI plan -> placed in AI category')
# categorize re-sorts fallback items and frees the Other slot
tg = [i['id'] for i in L['items'] if i.get('catFb')]
dairy = [c['id'] for c in L['categories'] if c['name'] == 'Dairy'][0]
save(L, lambda l: H.apply_cat_plan(l, {'create': [{'ref': 'p', 'name': 'Produce'}], 'assign': [[0, dairy], [1, 'p']]}, tg))
ok(valid(L) and not any(i.get('catFb') for i in L['items']) and not H.cat_by_name(L, 'Other'), 'categorize moves catFb items out; empty "Other" pruned: ' + ', '.join(c['name'] for c in L['categories']))
# fill to 5, then voice add with unknown new category -> fallback still valid, <=5
for n in ['Frozen', 'Pantry']:
    save(L, lambda l: H.apply_ops(l, [{'op': 'add', 'text': n + ' thing', 'catName': n}]))
ok(len(L['categories']) == 5, '5 categories now')
plan_v = {'add': [{'text': 'Dish soap', 'cat': 'new:Household'}, {'text': 'Batteries'}], 'cat_rename': []}
save(L, lambda l: H.apply_ops(l, H.plan_to_ops(plan_v, l['items']), 'voice'))
ok(valid(L), 'voice add at cap with new:/missing category -> still valid (fallback), <=5 categories')
# import/suggest catName at cap (not matching) without AI -> fallback
save(L, lambda l: H.apply_ops(l, [{'op': 'add', 'text': 'Napkins', 'catName': 'Party'}]))
ok(valid(L), 'import/suggest catName at cap -> valid fallback')
ok(H.needs_ai_cat(L, {'op': 'add', 'text': 'Candles', 'catName': 'Party'}) and not H.needs_ai_cat(L, {'op': 'add', 'text': 'x', 'catName': 'Frozen'}), 'needs_ai_cat: unmatched name at cap -> AI; matching name -> no AI')
# undo-restore with a pruned category -> catName recreates/matches; otherwise fallback
it = L['items'][0]; snap = dict(it)
save(L, lambda l: H.apply_ops(l, [{'op': 'delete', 'id': it['id']}]))
save(L, lambda l: H.apply_ops(l, [{'op': 'add', 'restore': True, 'id': snap['id'], 'text': snap['text'], 'cat': 'cGONE1', 'catName': 'Dairy'}]))
ok(valid(L) and any(i['id'] == snap['id'] for i in L['items']), 'undo-restore with stale cat id -> valid category')
# manual move to "Other" -> real category
save(L, lambda l: H.apply_ops(l, [{'op': 'setcat', 'id': L['items'][1]['id'], 'cat': '', 'lock': True}]))
ok(valid(L) and L['items'][1].get('catLocked'), 'manual "Other" -> real category, locked')
# legacy list (no categories) touched by any op -> all items get a category
LG = {'id': 'y' * 12, 'title': 'Old', 'items': [{'id': 'a1b2c3d4', 'text': 'Tent', 'struck': False}, {'id': 'e5f6g7h8', 'text': 'Map', 'struck': True}]}
save(LG, lambda l: H.apply_ops(l, [{'op': 'strike', 'id': 'a1b2c3d4'}]))
ok(valid(LG), 'legacy list touched by any op -> every item (incl. done) has a category')
# copy path
src = dict(L); nl = {'id': 'z' * 12, 'items': [dict(i) for i in L['items']] + [{'id': 'q1w2e3r4', 'text': 'legacy'}], 'categories': [dict(c) for c in L['categories']]}
H.enforce_cats(nl); ok(valid(nl), 'copy path -> valid')
# deleteAll
save(L, lambda l: H.apply_ops(l, [{'op': 'deleteAll'}])); ok(L['categories'] == [] and L['items'] == [], 'deleteAll -> no items, no categories')
print('RESULT', 'FAIL' if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
