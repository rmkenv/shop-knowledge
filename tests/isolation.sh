#!/usr/bin/env bash
# Cross-tenant isolation test. See tests/README.md for setup. Exits non-zero if anything fails.
: "${TEST_DATABASE_URL:?set TEST_DATABASE_URL to a THROWAWAY database}"
cd "$(mktemp -d)"
S="springfield.example.com"; R="riverton.example.com"; U=${TEST_APP:-localhost:3100}
J='-H content-type:application/json'
c(){ curl -s -o /dev/null -w "%{http_code}" "$@"; }                    # status only
sp(){ H=$1; shift; curl -s -H "Host: $H" "$@"; }                       # body, with host
db(){ psql "$TEST_DATABASE_URL" -tAc "$1"; }
lg(){ xf=(); [ -n "$XFF" ] && xf=(-H "X-Forwarded-For: $XFF"); code=$(curl -s -D hdr.$$ -o /dev/null -w "%{http_code}" -H "Host: $1" "${xf[@]}" $J -d "$3" $U/api/auth/login); v=$(grep -i '^set-cookie: kc_session=' hdr.$$ | sed -E 's/^[^=]*=([^;]*);.*/\1/'); [ -n "$v" ] && printf '%s' "$v" > $2; rm -f hdr.$$; echo $code; }
pass=0; fail=0
t(){ if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "  ok   $1"; else fail=$((fail+1)); echo "  FAIL $1: got [$2] want [$3]"; fi; }

echo "(creating the two test orgs)"; for o in "springfield:Springfield DPW:temp-pass-spring1" "riverton:Riverton Utilities:temp-pass-river11"; do IFS=: read sl nm pw <<<"$o"; DATABASE_URL="$TEST_DATABASE_URL" node "$OLDPWD/scripts/create-org.mjs" "$sl" "$nm" Pat "$pw" >/dev/null || exit 1; done
echo "== host handling"
t "unknown workspace page"  "$(c -H 'Host: nope.example.com' $U/)" 404
t "unknown workspace api"   "$(c -H 'Host: nope.example.com' $J -d '{}' $U/api/auth/login)" 404
t "www is not a workspace"  "$(c -H 'Host: www.example.com' $U/)" 404
t "bad slug chars rejected" "$(c -H 'Host: a_b.example.com' $U/)" 404
t "springfield login page"  "$(c -H "Host: $S" $U/login)" 200
t "*.localhost works too"   "$(c -H 'Host: springfield.localhost' $U/login)" 200

echo "== org-scoped sign-in (same name 'Pat' in both orgs)"
t "springfield Pat + springfield pw" "$(lg $S sp.jar '{"name":"Pat","password":"temp-pass-spring1"}')" 200
t "riverton Pat + riverton pw"       "$(lg $R rv.jar '{"name":"Pat","password":"temp-pass-river11"}')" 200
t "springfield Pat + riverton pw"    "$(c -H "Host: $S" $J -d '{"name":"Pat","password":"temp-pass-river11"}' $U/api/auth/login)" 401
t "riverton Pat + springfield pw"    "$(c -H "Host: $R" $J -d '{"name":"Pat","password":"temp-pass-spring1"}' $U/api/auth/login)" 401

echo "== sessions are bound to their org"
t "springfield cookie works on springfield" "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp.jar)" $U/api/interview?sessionId=00000000-0000-0000-0000-000000000000)" 404   # authed, just no such session
t "springfield cookie on riverton host"     "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat sp.jar)" $U/api/interview?sessionId=00000000-0000-0000-0000-000000000000)" 401
t "forged x-org-slug header ignored"        "$(c -H "Host: $R" -H 'x-org-slug: springfield' -H "Cookie: kc_session=$(cat sp.jar)" $U/api/interview?sessionId=00000000-0000-0000-0000-000000000000)" 401
t "forged header can't switch riverton's own cookie" "$(sp $R -H 'x-org-slug: springfield' -H "Cookie: kc_session=$(cat rv.jar)" $U/api/auth/password -H content-type:application/json -d '{"current":"x","next":"longenoughpw1"}' | grep -c 'current password is wrong')" 1
t "tampered cookie"                         "$(c -H "Host: $S" -H 'Cookie: kc_session=abc.def' $U/api/users -X DELETE)" 401

echo "== temporary password banner + change"
t "banner shown"       "$(sp $S -H "Cookie: kc_session=$(cat sp.jar)" $U/ | grep -c 'Change your temporary password')" 1
t "wrong current pw"   "$(sp $S $J -H "Cookie: kc_session=$(cat sp.jar)" -d '{"current":"nope","next":"brand-new-pass-1"}' $U/api/auth/password | grep -c 'current password is wrong')" 1
t "short new pw"       "$(sp $S $J -H "Cookie: kc_session=$(cat sp.jar)" -d '{"current":"temp-pass-spring1","next":"short"}' $U/api/auth/password | grep -c 'at least 10')" 1
t "change ok"          "$(c -H "Host: $S" $J -H "Cookie: kc_session=$(cat sp.jar)" -d '{"current":"temp-pass-spring1","next":"brand-new-pass-1"}' $U/api/auth/password)" 200
t "banner gone"        "$(sp $S -H "Cookie: kc_session=$(cat sp.jar)" $U/ | grep -c 'Change your temporary password')" 0
t "old pw rejected"    "$(c -H "Host: $S" $J -d '{"name":"Pat","password":"temp-pass-spring1"}' $U/api/auth/login)" 401
t "new pw works"       "$(c -H "Host: $S" $J -d '{"name":"Pat","password":"brand-new-pass-1"}' $U/api/auth/login)" 200
t "riverton Pat unaffected" "$(c -H "Host: $R" $J -d '{"name":"Pat","password":"temp-pass-river11"}' $U/api/auth/login)" 200

echo "== build up springfield data (mock Claude)"
for r in interviewer crew; do sp $S $J -H "Cookie: kc_session=$(cat sp.jar)" -d "{\"name\":\"sp_$r\",\"role\":\"$r\",\"password\":\"longenoughpw1\"}" $U/api/users >/dev/null; lg $S sp_$r.jar "{\"name\":\"sp_$r\",\"password\":\"longenoughpw1\"}" >/dev/null; done
t "team add sets must_change" "$(db "select count(*) from users u join orgs o on o.id=u.org_id where o.slug='springfield' and u.name like 'sp_%' and u.must_change_password")" 2
SID=$(sp $S $J -H "Cookie: kc_session=$(cat sp_interviewer.jar)" -d '{"name":"Bob Hale","role":"Operator","years":"31","topic":"lift stations","consent":true}' $U/api/sessions | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')
TURN=$(sp $S $J -H "Cookie: kc_session=$(cat sp_interviewer.jar)" -d "{\"sessionId\":\"$SID\",\"answer\":\"Kill the power at Elm St first.\"}" $U/api/interview | python3 -c 'import sys,json;print(json.load(sys.stdin)["turnId"])')
t "sop generated"      "$(sp $S $J -H "Cookie: kc_session=$(cat sp_interviewer.jar)" -d "{\"sessionId\":\"$SID\"}" $U/api/sop | grep -c '"written":1')" 1
SOP=$(db "select id from sops where session_id='$SID'")
sp $S $J -H "Cookie: kc_session=$(cat sp.jar)" -d "{\"sopId\":$SOP,\"action\":\"save\",\"markdown\":\"## Steps\\n1. Kill power.\"}" $U/api/sop/review >/dev/null
t "approve ok"         "$(sp $S $J -H "Cookie: kc_session=$(cat sp.jar)" -d "{\"sopId\":$SOP,\"action\":\"approve\"}" $U/api/sop/review | grep -c '"status":"approved"')" 1
t "crew sees approved" "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp_crew.jar)" $U/report/$SID)" 200
EMP=$(db "select employee_id from sessions where id='$SID'")
USERID=$(db "select id from users where name='sp_crew'")
echo "$SID $TURN $SOP $EMP $USERID" > ids.txt

echo "== riverton attacks springfield's ids (every one must fail)"
t "read transcript"      "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" "$U/api/interview?sessionId=$SID")" 404
t "answer into session"  "$(c -H "Host: $R" $J -H "Cookie: kc_session=$(cat rv.jar)" -d "{\"sessionId\":\"$SID\",\"answer\":\"injected\"}" $U/api/interview)" 404
t "generate sops"        "$(c -H "Host: $R" $J -H "Cookie: kc_session=$(cat rv.jar)" -d "{\"sessionId\":\"$SID\"}" $U/api/sop)" 404
t "review sop (approve)" "$(c -H "Host: $R" $J -H "Cookie: kc_session=$(cat rv.jar)" -d "{\"sopId\":$SOP,\"action\":\"reject\"}" $U/api/sop/review)" 404
t "chat"                 "$(c -H "Host: $R" $J -H "Cookie: kc_session=$(cat rv.jar)" -d "{\"sessionId\":\"$SID\",\"messages\":[{\"role\":\"user\",\"content\":\"x\"}]}" $U/api/chat)" 404
t "audio download"       "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" "$U/api/audio?turnId=$TURN")" 404
t "audio upload"         "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" -X POST --data-binary x -H 'content-type: audio/webm' "$U/api/audio?sessionId=$SID&turnId=$TURN")" 404
t "report page"          "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" $U/report/$SID)" 404
t "follow-up w/ their employee" "$(c -H "Host: $R" $J -H "Cookie: kc_session=$(cat rv.jar)" -d "{\"employeeId\":\"$EMP\",\"consent\":true}" $U/api/sessions)" 404
t "remove their user"    "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" -X DELETE "$U/api/users?id=$USERID")" 404
t "their data not listed on home"  "$(sp $R -H "Cookie: kc_session=$(cat rv.jar)" $U/ | grep -c 'Bob Hale')" 0
t "their people not on /new"       "$(sp $R -H "Cookie: kc_session=$(cat rv.jar)" $U/new | grep -c 'Bob Hale')" 0
t "their team not on /team"        "$(sp $R -H "Cookie: kc_session=$(cat rv.jar)" $U/team | grep -c 'sp_crew')" 0
t "springfield data unchanged"     "$(db "select status from sops where id=$SOP")|$(db "select count(*) from turns where session_id='$SID'")" "approved|3"

echo "== riverton works independently, same employee name"
RSID=$(sp $R $J -H "Cookie: kc_session=$(cat rv.jar)" -d '{"name":"Bob Hale","role":"Other Bob","consent":true}' $U/api/sessions | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')
t "riverton session created"   "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" "$U/api/interview?sessionId=$RSID")" 200
t "springfield can't see it"   "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp.jar)" "$U/api/interview?sessionId=$RSID")" 404
t "two separate Bob Hales"     "$(db "select count(distinct org_id) from employees where name='Bob Hale'")" 2
t "every row carries an org"   "$(db "select count(*) from turns where org_id is null")" 0

echo "== suspended workspace"
db "update orgs set status='suspended' where slug='riverton'" >/dev/null
t "login blocked"        "$(c -H "Host: $R" $J -d '{"name":"Pat","password":"temp-pass-river11"}' $U/api/auth/login)" 403
t "existing cookie dead" "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" "$U/api/interview?sessionId=$RSID")" 401
t "page says suspended"  "$(sp $R $U/ | grep -c 'Workspace suspended')" 1
t "springfield unaffected" "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp.jar)" "$U/api/interview?sessionId=$SID")" 200
db "update orgs set status='active' where slug='riverton'" >/dev/null
t "reactivated, old cookie works again" "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" "$U/api/interview?sessionId=$RSID")" 200

echo "== usage metering and monthly cap"
t "usage recorded for springfield"       "$(db "select count(*)>0 from usage u join orgs o on o.id=u.org_id where o.slug='springfield'")" t
t "riverton only used what it did (interview)" "$(db "select count(*) from usage u join orgs o on o.id=u.org_id where o.slug='riverton' and u.kind in ('sop','chat','extract')")" 0
t "riverton context can't read springfield usage" "$(psql "$TEST_DATABASE_URL" -qtA <<SQL | grep -E '^[0-9]+$' | tail -1
begin; set local role kc_app; select set_config('app.org_id', (select id from orgs where slug='riverton')::text, true);
select count(*) from usage where kind in ('sop','chat','extract'); rollback;
SQL
)" 0
db "update orgs set settings = jsonb_build_object('monthly_token_cap', 1) where slug='riverton'" >/dev/null
t "capped org blocked"            "$(c -H "Host: $R" $J -H "Cookie: kc_session=$(cat rv.jar)" -d '{"name":"Capped Carl","consent":true}' $U/api/sessions)" 429
t "cap message is plain"          "$(sp $R $J -H "Cookie: kc_session=$(cat rv.jar)" -d '{"name":"Capped Carl","consent":true}' $U/api/sessions | grep -c 'monthly AI limit')" 1
t "another org unaffected by cap" "$(c -H "Host: $S" $J -H "Cookie: kc_session=$(cat sp_interviewer.jar)" -d '{"name":"Cap Test","consent":true}' $U/api/sessions)" 200
db "update orgs set settings = '{}' where slug='riverton'" >/dev/null
t "cap lifted, works again"       "$(c -H "Host: $R" $J -H "Cookie: kc_session=$(cat rv.jar)" -d '{"name":"Capped Carl","consent":true}' $U/api/sessions)" 200
t "usage report script runs"      "$(DATABASE_URL="$TEST_DATABASE_URL" node "$OLDPWD/scripts/usage.mjs" | grep -c 'springfield')" 1

echo "== printable procedures"
t "crew opens approved procedure"   "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp_crew.jar)" $U/procedure/$SOP)" 200
t "shows approver and org"          "$(sp $S -H "Cookie: kc_session=$(cat sp_crew.jar)" $U/procedure/$SOP | grep -c 'Approved by')" 1
t "other org can't open it"         "$(c -H "Host: $R" -H "Cookie: kc_session=$(cat rv.jar)" $U/procedure/$SOP)" 404
t "logged out is sent to sign in"   "$(c -H "Host: $S" $U/procedure/$SOP)" 307
t "garbage id"                      "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp.jar)" $U/procedure/abc)" 404
db "insert into sops (session_id, task, markdown, status, org_id) select id, 'Unreviewed task', 'Step one', 'draft', org_id from sessions where id='$SID'" >/dev/null
DRAFT=$(db "select id from sops where task='Unreviewed task'")
t "draft hidden from crew"          "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp_crew.jar)" $U/procedure/$DRAFT)" 404
t "draft preview for staff is marked" "$(sp $S -H "Cookie: kc_session=$(cat sp_interviewer.jar)" $U/procedure/$DRAFT | grep -c 'Not approved for use')" 1

echo "== asset export"
psql "$TEST_DATABASE_URL" -q <<SQL
insert into facts (session_id, turn_id, type, task, asset_tag, content, org_id)
select '$SID', $TURN, 'step', 'Injection test', '=HYPERLINK("http://evil.example","click")', '+cmd|calc', org_id from sessions where id='$SID';
SQL
CSV=$(sp $S -H "Cookie: kc_session=$(cat sp_interviewer.jar)" $U/api/export/assets)
t "csv has header and the asset"    "$(echo "$CSV" | grep -c 'Elm St Lift Station')" 1
t "csv header columns"              "$(echo "$CSV" | head -1 | tr -d '\357\273\277\r')" '"registry_tag","registry_name","said_as","task","type","note","employee","interviewed_on","confidence","procedure_status"'
t "formula in a cell is neutralized" "$(echo "$CSV" | grep -c "\"'=HYPERLINK")" 1
t "no cell starts with a bare ="     "$(echo "$CSV" | grep -c '^"=')" 0
t "csv content type"                "$(curl -s -o /dev/null -w '%{content_type}' -H "Host: $S" -H "Cookie: kc_session=$(cat sp_interviewer.jar)" $U/api/export/assets)" "text/csv; charset=utf-8"
t "other org's csv is header-only"  "$(sp $R -H "Cookie: kc_session=$(cat rv.jar)" $U/api/export/assets | grep -c .)" 1
t "crew can't export"               "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp_crew.jar)" $U/api/export/assets)" 403
t "logged out can't export"         "$(c -H "Host: $S" $U/api/export/assets)" 401
t "assets page lists it"            "$(sp $S -H "Cookie: kc_session=$(cat sp_interviewer.jar)" $U/assets | grep -c 'Elm St Lift Station')" 1
t "other org's assets page is empty" "$(sp $R -H "Cookie: kc_session=$(cat rv.jar)" $U/assets | grep -c 'Elm St Lift Station')" 0
t "crew can't open assets page"     "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp_crew.jar)" $U/assets)" 307

echo "== default host (existing single-org deployment)"
db "insert into employees (name, consent_at, org_id) select 'Old Bob', now(), id from orgs where slug='default'" >/dev/null
db "insert into sessions (employee_id, topic, org_id) select e.id, 'legacy', e.org_id from employees e where e.name='Old Bob'" >/dev/null
db "insert into users (name, role, password_hash, org_id) select 'Old Sup','supervisor','x:y', id from orgs where slug='default'" >/dev/null
db "update users set password_hash='$(node -e "const c=require('crypto');const s='ab'.repeat(8);console.log(s+':'+c.scryptSync('legacy-password-1',s,64).toString('hex'))")' where name='Old Sup'" >/dev/null
t "login on plain host"   "$(lg localhost:3100 df.jar '{"name":"Old Sup","password":"legacy-password-1"}')" 200
t "sees legacy session"   "$(curl -s -H 'Host: localhost:3100' -H "Cookie: kc_session=$(cat df.jar)" $U/ | grep -c 'Old Bob')" 1
t "doesn't see springfield" "$(curl -s -H 'Host: localhost:3100' -H "Cookie: kc_session=$(cat df.jar)" $U/ | grep -c 'Bob Hale')" 0
t "default cookie not valid on springfield" "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat df.jar)" $U/api/users -X DELETE)" 401

echo "== sign-in lockout"
BAD='{"name":"Pat","password":"wrong-wrong-wrong"}'
for i in 1 2 3 4 5 6 7 8; do XFF=10.0.0.9 lg $R x.tmp "$BAD" >/dev/null; done
t "blocked after 8 failures, even with the right password" "$(XFF=10.0.0.9 lg $R x.tmp '{"name":"Pat","password":"temp-pass-river11"}')" 429
t "same name in another org unaffected"    "$(XFF=10.0.0.9 lg $S x.tmp '{"name":"Pat","password":"brand-new-pass-1"}')" 200
t "same person from another address is fine" "$(XFF=10.0.0.10 lg $R x.tmp '{"name":"Pat","password":"temp-pass-river11"}')" 200
for i in $(seq 1 30); do XFF=10.0.0.11 lg $S x.tmp "{\"name\":\"guess$i\",\"password\":\"nope-nope-nope\"}" >/dev/null; done
t "one address guessing many names is stopped" "$(XFF=10.0.0.11 lg $S x.tmp '{"name":"Pat","password":"brand-new-pass-1"}')" 429
t "failures are stored per org"            "$(db "select count(distinct org_id) from login_failures")" 2
db "delete from login_failures" >/dev/null
t "lockout clears"                         "$(XFF=10.0.0.9 lg $R x.tmp '{"name":"Pat","password":"temp-pass-river11"}')" 200
for i in 1 2 3; do XFF=10.0.0.12 lg $R x.tmp "$BAD" >/dev/null; done
XFF=10.0.0.12 lg $R x.tmp '{"name":"Pat","password":"temp-pass-river11"}' >/dev/null
t "a successful sign-in resets the count"  "$(db "select count(*) from login_failures where ip='10.0.0.12'")" 0

echo "== concurrency / pool"
seq 1 40 | xargs -P 20 -I{} curl -s -o /dev/null -w "%{http_code}\n" -H "Host: $S" -H "Cookie: kc_session=$(cat sp.jar)" $U/ | sort | uniq -c | tr '\n' ' '; echo
t "pool still healthy"  "$(c -H "Host: $S" -H "Cookie: kc_session=$(cat sp.jar)" $U/)" 200
echo; echo "PASSED $pass, FAILED $fail"
[ "$fail" -eq 0 ]
