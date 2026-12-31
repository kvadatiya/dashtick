"""Offline tests for DashTick voice repair + near-duplicate matching + reply text (no OpenAI)."""
import sys, os, copy
sys.path.insert(0, os.environ.get('DT_SRC', os.path.join(os.path.dirname(__file__), '..', 'backend')))
os.environ.setdefault('AWS_DEFAULT_REGION', 'us-east-1')
import handler as h

def L(*texts):
    return {'id': 'x', 'title': 'T', 'items': [{'id': 'i%d' % n, 'text': t, 'struck': s} for n, (t, s) in enumerate(texts)]}

def run(lst, transcript, ai_plan):
    plan = h.repair_voice_plan(transcript, copy.deepcopy(ai_plan), lst['items'])
    plan = h.match_done_targets(transcript, plan, lst['items'])
    ops = h.plan_to_ops(plan, lst['items'])
    summ, undo = h.apply_ops(lst, ops, 'voice')
    return summ, h.voice_reply(summ, transcript)

def state(lst):
    return [(i['text'], bool(i.get('struck'))) for i in lst['items']]

R = []
def check(name, cond, detail=''):
    R.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))

# near-duplicate key
for a, b in [('Take out trash', 'Take out the trash'), ('Takeout trash', 'take out trash'), ('Eggs', 'egg'), ('The Milk', 'milk'),
             ('Batteries', 'battery'), ('Turn off electricals', 'turn off the electricals!'), ('Tomatoes', 'tomato')]:
    check('key %r == %r' % (a, b), h.voice_key(a) == h.voice_key(b), (h.voice_key(a), h.voice_key(b)))
for a, b in [('Trash', 'Take out trash'), ('Whole milk', 'Oat milk'), ('Milk', 'Milk chocolate')]:
    check('key %r != %r' % (a, b), h.voice_key(a) != h.voice_key(b))

# Voice sequence regression
lst = L(('Charge Tesla', False))
s, rep = run(lst, 'Take out trash.', {'add': []})
check('Take out trash added', state(lst) == [('Charge Tesla', False), ('Take out trash', False)] and rep == 'Added Take out trash', (state(lst), rep))
s, rep = run(lst, 'Add take out the trash.', {'add': [{'text': 'Take out the trash'}]})
check('Add take out the trash -> no dup, nothing ticked', state(lst) == [('Charge Tesla', False), ('Take out trash', False)] and rep == 'Take out trash is already on your list', (state(lst), rep))
s, rep = run(lst, 'Turn off electricals.', {'strike': ['i0']})
check('Turn off electricals added', ('Turn off electricals', False) in state(lst) and ('Charge Tesla', False) in state(lst) and rep == 'Added Turn off electricals', (state(lst), rep))
s, rep = run(lst, 'Turn off the electricals.', {'add': []})
check('Turn off the electricals -> already', len(state(lst)) == 3 and rep == 'Turn off electricals is already on your list', (state(lst), rep))
lst2 = L()
s, rep = run(lst2, 'Fold clothes, take pictures, send emails.', {'add': []})
check('3 to-dos', len(state(lst2)) == 3 and rep == 'Added 3 items: Fold clothes, Take pictures and Send emails', (state(lst2), rep))

# check-off near-dup
lst = L(('Take out trash', False), ('Milk', False))
s, rep = run(lst, 'Check off take out the trash.', {'strike': []})
check('Check off take out the trash ticks Take out trash', state(lst) == [('Take out trash', True), ('Milk', False)] and rep == 'Checked off Take out trash', (state(lst), rep))
lst = L(('Take out trash', False), ('Milk', False))
s, rep = run(lst, 'Remove the takeout trash', {'strike': [], 'add': [{'text': 'Takeout trash'}]})
check('Remove the takeout trash ticks Take out trash, no add', state(lst) == [('Take out trash', True), ('Milk', False)], state(lst))
lst = L(('Milk', False), ('Eggs', False))
s, rep = run(lst, 'Add milk and eggs', {'add': [{'text': 'Milk'}, {'text': 'Eggs'}]})
check('Add milk and eggs (already there)', state(lst) == [('Milk', False), ('Eggs', False)] and rep == 'Milk and Eggs are already on your list', (state(lst), rep))
s, rep = run(lst, 'We got the milk', {'strike': ['i0']})
check('We got the milk', state(lst) == [('Milk', True), ('Eggs', False)] and rep == 'Checked off Milk', (state(lst), rep))
s, rep = run(lst, 'Check off eggs', {'strike': ['i1']})
check('Check off eggs', ('Eggs', True) in state(lst) and rep == 'Checked off Eggs', (state(lst), rep))
lst = L()
s, rep = run(lst, 'Add two gallons of orange juice', {'add': [{'text': 'Orange juice', 'qty': '2 gallons'}]})
check('quantity add', rep == 'Added Orange juice' and lst['items'][0].get('qty') == '2 gallons', rep)
lst = L(('Bread', False))
s, rep = run(lst, 'Add milk, we got the bread', {'add': [{'text': 'Milk'}], 'strike': ['i0']})
check('mixed add + got', state(lst) == [('Bread', True), ('Milk', False)] and rep == 'Added Milk. Checked off Bread', (state(lst), rep))
lst = L(('Milk', True))
s, rep = run(lst, 'Add milk', {'unstrike': ['i0']})
check('add struck milk -> back', state(lst) == [('Milk', False)] and rep == 'Put Milk back on your list', (state(lst), rep))
lst = L(('Milk', False))
s, rep = run(lst, 'What is on my list?', {'add': []})
check('question', state(lst) == [('Milk', False)] and rep == 'No changes to your list', rep)
# manual typed add path unchanged: exact norm only
lst = L(('Take out trash', False))
s, u = h.apply_ops(lst, [{'op': 'add', 'text': 'Take out the trash'}], 'manual')
check('manual add path unchanged (no near-dup merge)', len(lst['items']) == 2, state(lst))

print(sum(ok for _, ok in R), '/', len(R), 'passed')
sys.exit(0 if all(ok for _, ok in R) else 1)
