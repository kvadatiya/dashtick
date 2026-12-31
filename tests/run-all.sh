#!/bin/bash
# Full DashTick suite (mocked AI; ai-real.js is excluded on purpose). Usage: BASE=http://localhost:8000/ API_URL=http://localhost:3000 ./run-all.sh [logname]
cd "$(dirname "$0")"; mkdir -p redesign; BASE=${BASE:-http://localhost:8000/}; export BASE; LOG=redesign/${1:-tests-full}.log; : > $LOG
SITE=${SITE:-$(echo "$BASE" | sed 's#/$##')}; export SITE
fails=0
for t in e2e actions-row activity activity-coalesce ai-mock categories copy dedupe emoji menu-icon mic mic-label order-and-tap rename-kbd tap-mic theme undo rebrand reminders dashtick archive; do
  echo "=== $t.js ($BASE)" | tee -a $LOG; timeout 600 node $t.js >> $LOG 2>&1; rc=$?; [ $rc -ne 0 ] && { fails=$((fails+1)); echo "!!! $t.js exit $rc" | tee -a $LOG; }
done
for t in order_unit invariant_unit reminders_unit voice_followup_unit voice_repair_unit; do echo "=== $t.py" | tee -a $LOG; python3 $t.py >> $LOG 2>&1 || { fails=$((fails+1)); echo "!!! $t.py failed" | tee -a $LOG; }; done
echo "PASS lines: $(grep -c '^PASS' $LOG)  FAIL lines: $(grep -c '^FAIL ' $LOG)  failing files: $fails" | tee -a $LOG
grep -n "^FAIL \|PAGEERROR" $LOG | head -30
exit $fails
