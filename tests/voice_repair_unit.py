"""Offline unit tests for the DashTick voice action-item repair (no network / no OpenAI).
Runs repair_voice_plan + plan_to_ops + apply_ops on simulated AI plans."""
import sys, os, copy
sys.path.insert(0, os.environ.get('DT_SRC', os.path.join(os.path.dirname(__file__), '..', 'backend')))
os.environ.setdefault('AWS_DEFAULT_REGION', 'us-east-1')
import handler as h

def L(*texts):
    return {'id': 'x', 'title': 'T', 'items': [{'id': 'i%d' % n, 'text': t, 'struck': s} for n, (t, s) in enumerate(texts)]}

def run(lst, transcript, ai_plan):
    plan = h.repair_voice_plan(transcript, copy.deepcopy(ai_plan), lst['items'])
    ops = h.plan_to_ops(plan, lst['items'])
    summ, undo = h.apply_ops(lst, ops, 'voice')
    return summ

def state(lst):
    return [(i['text'], bool(i.get('struck'))) for i in lst['items']]

results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))

# --- Reported utterances and variants (AI plans as observed live before the fix)
lst = L(('Charge Tesla', False))
for t, ai in [("Add takeout trash to dash tick.", {'add': []}),
              ("Aaj takeout trash to dashtek.", {'add': [], 'reply': 'reminder'}),
              ("aj takeout trash to dash tik.", {'add': []}),
              ("Take out trash.", {'add': []}),
              ("Add take out the trash.", {'add': [{'text': 'Take out the trash'}]})]:
    run(lst, t, ai)
exp = {'Add takeout trash to dash tick.': 'Take out trash', 'Add take out the trash.': 'Take out the trash'}
check('trash variants added', [x[0] for x in state(lst)] == ['Charge Tesla', 'Take out trash'], state(lst))  # near-dup of 'Take out trash' (approved follow-up)

lst = L(('Charge Tesla', False))
run(lst, "Turn off electricals.", {'strike': ['i0']})
check('Turn off electricals added, Charge Tesla NOT struck', state(lst) == [('Charge Tesla', False), ('Turn off electricals', False)], state(lst))
run(lst, "Add turn off electricals to my list.", {'add': [{'text': 'Turn off electricals'}]})
check('Add turn off electricals to my list -> no duplicate', state(lst) == [('Charge Tesla', False), ('Turn off electricals', False)], state(lst))
run(lst, "Remind me to take out the trash.", {'add': []})
check('Remind me to take out the trash added', ('Take out the trash', False) in state(lst), state(lst))

lst = L(('Takeout trash', False), ('Dash stick', False))
run(lst, "Take out the trash.", {'strike': ['i0']})
check('Take out the trash does not tick off existing Takeout trash', not any(s for _, s in state(lst)), state(lst))

lst = L()
run(lst, "Fold clothes, take pictures, send emails.", {'add': []})
check('multi to-dos split', [x[0] for x in state(lst)] == ['Fold clothes', 'Take pictures', 'Send emails'], state(lst))
lst = L()
run(lst, "Pick up dry cleaning.", {'add': [{'text': 'Dry cleaning'}]})
check('verb kept verbatim', state(lst) == [('Pick up dry cleaning', False)], state(lst))
for t in ["Call mom.", "Pay the electricity bill.", "Book dentist appointment.", "Turn off the lights.", "Remind me to call the plumber."]:
    lst = L(); run(lst, t, {'add': []})
    check('bare to-do: ' + t, state(lst) == [(t.strip('.').replace('Remind me to ', '').capitalize() if t.startswith('Remind') else t.strip('.'), False)], state(lst))
lst = L(('Takeout trash', False))
run(lst, "Trash.", {'add': []})
check('bare Trash. added when not on list', ('Trash', False) in state(lst), state(lst))
lst = L(('Trash', False))
run(lst, "Trash.", {'add': []})
check('bare Trash. not duplicated', state(lst) == [('Trash', False)], state(lst))
lst = L()
run(lst, "Add takeout trash to dash stick.", {'add': [{'text': 'Dash stick'}]})
check('app name never added as item', state(lst) == [('Take out trash', False)], state(lst))

# --- regressions: normal commands keep AI behaviour
lst = L()
run(lst, "Add milk and eggs", {'add': [{'text': 'Milk'}, {'text': 'Eggs'}]})
check('add milk and eggs', state(lst) == [('Milk', False), ('Eggs', False)], state(lst))
run(lst, "Add bread, butter and bananas", {'add': [{'text': 'Bread'}, {'text': 'Butter'}, {'text': 'Bananas'}]})
check('add bread, butter and bananas', len(state(lst)) == 5, state(lst))
run(lst, "Remove milk", {'strike': [lst['items'][0]['id']]})
check('remove milk strikes', ('Milk', True) in state(lst), state(lst))
run(lst, "Check off eggs", {'strike': [lst['items'][1]['id']]})
check('check off eggs strikes', ('Eggs', True) in state(lst), state(lst))
run(lst, "We got the bread", {'strike': [lst['items'][2]['id']]})
check('we got the bread strikes', ('Bread', True) in state(lst), state(lst))
run(lst, "We packed the bananas", {'strike': [lst['items'][4]['id']]})
check('we packed the bananas strikes', ('Bananas', True) in state(lst), state(lst))
run(lst, "Mark butter done", {'strike': [lst['items'][3]['id']]})
check('mark butter done strikes', ('Butter', True) in state(lst), state(lst))
lst = L()
run(lst, "Add milk, we got the bread", {'add': [{'text': 'Milk'}]})
check('mixed add + got keeps AI', state(lst) == [('Milk', False)], state(lst))
lst = L()
run(lst, "Add two gallons of orange juice", {'add': [{'text': 'Orange juice', 'qty': '2 gallons'}]})
check('quantities kept', lst['items'][0].get('qty') == '2 gallons' and lst['items'][0]['text'] == 'Orange juice', lst['items'])
lst = L(('Milk', True))
run(lst, "Add milk", {'unstrike': ['i0']})
check('add struck milk -> unstruck, no dup', state(lst) == [('Milk', False)], state(lst))
lst = L(('Milk', False))
run(lst, "milk", {'add': []})
check('bare milk already on list -> nothing', state(lst) == [('Milk', False)], state(lst))
lst = L()
run(lst, "What is on my list?", {'add': []})
check('question adds nothing', state(lst) == [], state(lst))
lst = L()
run(lst, "Thank you.", {'add': []})
check('filler adds nothing', state(lst) == [], state(lst))
lst = L()
run(lst, "दो केले", {'add': [{'text': 'केले', 'qty': '2'}]})
check('Hindi kept', state(lst) == [('केले', False)], state(lst))
lst = L()
run(lst, "Add milk to my list", {'add': [{'text': 'Milk'}]})
check('add milk to my list', state(lst) == [('Milk', False)], state(lst))
lst = L()
run(lst, "Put sunscreen on the list", {'add': [{'text': 'Sunscreen'}]})
check('put sunscreen', state(lst) == [('Sunscreen', False)], state(lst))

for n, ok, d in results:
    print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)))
print(sum(ok for _, ok, _ in results), '/', len(results), 'passed')
sys.exit(0 if all(ok for _, ok, _ in results) else 1)
