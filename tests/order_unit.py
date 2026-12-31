# Stable categories: apply_cat_plan never moves categorized items, auto runs don't rename, failed items get catTried.
import os, sys; os.environ.setdefault('AWS_DEFAULT_REGION', 'us-east-1'); sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
import handler as h
ok = lambda c, m: print(('PASS ' if c else 'FAIL ') + m) or c
L = {'items': [{'id': 'a', 'text': 'Milk', 'cat': 'c1'}, {'id': 'b', 'text': 'Soap', 'cat': 'c2', 'catFb': True}, {'id': 'c', 'text': 'Rope', 'cat': 'c2', 'catFb': True}, {'id': 'd', 'text': 'Rice', 'cat': 'c2'}, {'id': 'e', 'text': 'Eggs', 'cat': 'c3'}],
     'categories': [{'id': 'c1', 'name': 'Dairy'}, {'id': 'c2', 'name': 'Pantry'}, {'id': 'c3', 'name': 'Fridge'}]}
plan = {'rename': [{'id': 'c1', 'name': 'Dairy & Eggs'}], 'assign': [[0, 'c2'], [1, 'zzz'], [2, 'c1']]}
n = h.apply_cat_plan(L, plan, ['a', 'b', 'c'], allow_rename=False); h.enforce_cats(L)
by = {i['id']: i for i in L['items']}
r = [ok(by['a']['cat'] == 'c1', 'categorized item keeps its category (AI asked to move it)'),
     ok(L['categories'][0]['name'] == 'Dairy', 'auto-organize does not rename categories'),
     ok(by['c']['cat'] == 'c1' and 'catFb' not in by['c'] and 'catTried' not in by['c'], 'fallback item placed once, flags cleared'),
     ok(by['b'].get('catTried') and by['b'].get('catFb'), 'unplaceable item marked catTried (not retried every load)'),
     ok([c['id'] for c in L['categories']][:3] == ['c1', 'c2', 'c3'], 'category order unchanged')]
L2 = {'items': [{'id': 'a', 'text': 'Milk'}, {'id': 'z', 'text': 'Cheese', 'cat': 'c1'}], 'categories': [{'id': 'c1', 'name': 'Dairy'}]}
h.apply_cat_plan(L2, {'rename': [{'id': 'c1', 'name': 'Dairy & Eggs'}], 'assign': [[0, 'c1']]}, ['a'])
r.append(ok(L2['categories'][0]['name'] == 'Dairy & Eggs', 'renames still allowed when placing new items'))
print('RESULT', 'ALL PASS' if all(r) else 'FAIL'); sys.exit(0 if all(r) else 1)
