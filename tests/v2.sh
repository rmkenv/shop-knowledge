#!/usr/bin/env bash
# Tests for the asset registry, procedure history, audit log, transcription and two-step sign-in.
# Same setup as tests/README.md, and the app must run with TRANSCRIBE_API_KEY=test-key TRANSCRIBE_BASE_URL=http://localhost:4010 and the mock Claude server.
: "${TEST_DATABASE_URL:?set TEST_DATABASE_URL to a THROWAWAY database}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$(mktemp -d)"
A="acme.example.com"; B="borealis.example.com"; U=${TEST_APP:-localhost:3100}
J='-H content-type:application/json'
c(){ curl -s -o /dev/null -w "%{http_code}" "$@"; }
db(){ psql "$TEST_DATABASE_URL" -tAc "$1"; }
lg(){ code=$(curl -s -D hdr.$$ -o body.$$ -w "%{http_code}" -H "Host: $1" -H "X-Forwarded-For: ${XFF:-10.9.9.9}" $J -d "$3" $U/api/auth/login); v=$(grep -i '^set-cookie: kc_session=' hdr.$$ | sed -E 's/^[^=]*=([^;]*);.*/\1/'); [ -n "$v" ] && printf '%s' "$v" > $2; rm -f hdr.$$; echo $code; }
api(){ H=$1; J_=$2; shift 2; curl -s -H "Host: $H" -H "Cookie: kc_session=$(cat $J_)" "$@"; }   # api host jar curl-args...
code(){ H=$1; J_=$2; shift 2; curl -s -o /dev/null -w "%{http_code}" -H "Host: $H" -H "Cookie: kc_session=$(cat $J_)" "$@"; }
js(){ python3 -c "import sys,json;d=json.load(sys.stdin);print(d$1)"; }
totp(){ (cd "$ROOT" && node --no-warnings --experimental-strip-types -e "import('./lib/totp.ts').then(m=>console.log(m.codeAt('$1', Math.floor(Date.now()/30000)+($2))))"); }
pass=0; fail=0
t(){ if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "  ok   $1"; else fail=$((fail+1)); echo "  FAIL $1: got [$2] want [$3]"; fi; }

for o in "acme:Acme Water:temp-acme-pass1:Sam" "borealis:Borealis Gas:temp-bor-pass11:Bea"; do IFS=: read sl nm pw who <<<"$o"; DATABASE_URL="$TEST_DATABASE_URL" node "$ROOT/scripts/create-org.mjs" "$sl" "$nm" "$who" "$pw" >/dev/null || exit 1; done
lg $A sup.jar '{"name":"Sam","password":"temp-acme-pass1"}' >/dev/null
lg $B bsup.jar '{"name":"Bea","password":"temp-bor-pass11"}' >/dev/null
api $A sup.jar $J -d '{"name":"Ivy","role":"interviewer","password":"ivy-password-123"}' $U/api/users >/dev/null
api $A sup.jar $J -d '{"name":"Cal","role":"crew","password":"cal-password-123"}' $U/api/users >/dev/null
lg $A iv.jar '{"name":"Ivy","password":"ivy-password-123"}' >/dev/null
lg $A crew.jar '{"name":"Cal","password":"cal-password-123"}' >/dev/null

echo "== asset registry import"
CSV=$'Asset ID,Description,Building,Type,Also called\r\nELM-LS-1,Elm St Lift Station,Elm St,Lift station,Elm lift|Elm St pumps\r\nAHU-03,Air Handler 3,Library,AHU,\r\nAHU-03,dupe row,,,\r\n,no tag,,,\r\n'
imp(){ python3 -c "import json,sys;print(json.dumps({'csv':sys.argv[1]}))" "$2" | api $A $1 $J -d @- $U/api/assets/import; }
OUT=$(imp sup.jar "$CSV")
t "import ok"                       "$(echo "$OUT" | js '["ok"]')" True
t "two assets added"                "$(echo "$OUT" | js '["added"]')" 2
t "bad rows skipped"                "$(echo "$OUT" | js '["skipped"]')" 2
t "registry stored"                 "$(db "select count(*) from assets a join orgs o on o.id=a.org_id where o.slug='acme'")" 2
t "aliases stored"                  "$(db "select cardinality(aliases) from assets where tag='ELM-LS-1'")" 2
OUT=$(imp sup.jar "$CSV"); t "re-import adds none"  "$(echo "$OUT" | js '["added"]')" 0
t "interviewer can't import"        "$(python3 -c "import json;print(json.dumps({'csv':'tag\nX1'}))" | curl -s -o /dev/null -w '%{http_code}' -H "Host: $A" -H "Cookie: kc_session=$(cat iv.jar)" $J -d @- $U/api/assets/import)" 403
t "crew can't import"               "$(code $A crew.jar $J -d '{"csv":"tag\nX1"}' $U/api/assets/import)" 403
t "logged out can't import"         "$(c -H "Host: $A" $J -d '{"csv":"tag\nX1"}' $U/api/assets/import)" 401
t "no tag column rejected"          "$(code $A sup.jar $J -d '{"csv":"name,location\nPump,Plant"}' $U/api/assets/import)" 400
t "empty file rejected"             "$(code $A sup.jar $J -d '{"csv":"  "}' $U/api/assets/import)" 400
t "other org's registry untouched"  "$(db "select count(*) from assets a join orgs o on o.id=a.org_id where o.slug='borealis'")" 0

echo "== registry used in interviews"
SID=$(api $A iv.jar $J -d '{"name":"Walt Reyes","role":"Operator","years":"30","topic":"lift stations","consent":true}' $U/api/sessions | js '["id"]')
: > "$MOCKLOG" 2>/dev/null; rm -f "$MOCKLOG"
R=$(api $A iv.jar $J -d "{\"sessionId\":\"$SID\",\"answer\":\"Kill the power at Elm St first.\"}" $U/api/interview)
TURN=$(echo "$R" | js '["turnId"]')
t "fact linked to the registry"     "$(db "select a.tag from facts f join assets a on a.id=f.asset_id where f.session_id='$SID'")" ELM-LS-1
t "extractor was given the tags"    "$(python3 -c "import json;l=json.load(open('$MOCKLOG'));print(int(any('registered_assets' in json.dumps(x) and 'ELM-LS-1' in json.dumps(x) for x in l)))")" 1
t "what was said is kept as said"   "$(db "select asset_tag from facts where session_id='$SID'")" "Elm St Lift Station"
db "insert into facts (session_id, turn_id, type, task, asset_tag, content, org_id) select '$SID', $TURN, 'tool', 'Fan belt', 'ahu3', 'Use a B-52 belt', org_id from sessions where id='$SID'" >/dev/null
db "insert into facts (session_id, turn_id, type, task, asset_tag, content, org_id) select '$SID', $TURN, 'tool', 'Mystery', 'boiler thing', 'Hit it', org_id from sessions where id='$SID'" >/dev/null
OUT=$(imp sup.jar "$CSV"); t "a later import links earlier notes" "$(echo "$OUT" | js '["linked"]')" 1
t "ahu3 matched AHU-03"             "$(db "select a.tag from facts f join assets a on a.id=f.asset_id where f.asset_tag='ahu3'")" AHU-03
t "unknown name stays unlinked"     "$(db "select count(*) from facts where asset_tag='boiler thing' and asset_id is null")" 1
PAGE=$(api $A iv.jar $U/assets)
t "assets page groups by registry"  "$(echo "$PAGE" | grep -c 'ELM-LS-1')" 1
t "page shows the not-in-registry group" "$(echo "$PAGE" | grep -c 'Not in the registry')" 1
t "import form only for supervisors" "$(echo "$PAGE" | grep -c 'Asset registry CSV')" 0
t "supervisor sees the import form" "$(api $A sup.jar $U/assets | grep -c 'Asset registry CSV')" 1
EXP=$(api $A iv.jar $U/api/export/assets)
t "export has registry columns"     "$(echo "$EXP" | grep -c '"ELM-LS-1","Elm St Lift Station","Elm St Lift Station"')" 1
t "other org sees none of it"       "$(api $B bsup.jar $U/assets | grep -c 'ELM-LS-1')" 0
t "delete a registry entry (other org's id)" "$(code $B bsup.jar -X DELETE "$U/api/assets/registry?id=$(db "select id from assets where tag='AHU-03'")")" 404
t "delete own entry"                "$(code $A sup.jar -X DELETE "$U/api/assets/registry?id=$(db "select id from assets where tag='AHU-03'")")" 200
t "deleting leaves the note, unlinked" "$(db "select count(*) from facts where asset_tag='ahu3' and asset_id is null")" 1

echo "== procedure versions and audit log"
api $A iv.jar $J -d "{\"sessionId\":\"$SID\"}" $U/api/sop >/dev/null
SOP=$(db "select id from sops where session_id='$SID' and task='Lift station pump reset'")
t "generated version recorded"      "$(db "select action||':'||version from sop_versions where sop_id=$SOP order by id limit 1")" "generated:1"
api $A sup.jar $J -d "{\"sopId\":$SOP,\"action\":\"save\",\"markdown\":\"## Steps\\n1. Kill power.\"}" $U/api/sop/review >/dev/null
t "edit bumps the version"          "$(db "select version from sops where id=$SOP")" 2
t "edited version recorded"         "$(db "select action||':'||version||':'||actor from sop_versions where sop_id=$SOP order by id desc limit 1")" "edited:2:Sam"
t "approve"                         "$(code $A sup.jar $J -d "{\"sopId\":$SOP,\"action\":\"approve\"}" $U/api/sop/review)" 200
t "approved version recorded"       "$(db "select action||':'||status from sop_versions where sop_id=$SOP order by id desc limit 1")" "approved:approved"
t "history keeps every state"       "$(db "select count(*) from sop_versions where sop_id=$SOP")" 3
t "history page for staff"          "$(code $A iv.jar $U/history/$SOP)" 200
t "history page lists the edit"     "$(api $A iv.jar $U/history/$SOP | grep -o 'by Sam' | awk '{n++} END{print (n>=2)?"yes":"no"}')" yes
t "crew can't see history"          "$(code $A crew.jar $U/history/$SOP)" 307
t "other org can't see history"     "$(code $B bsup.jar $U/history/$SOP)" 404
t "app role can't rewrite history"  "$(psql "$TEST_DATABASE_URL" -tAc "begin; set local role kc_app; select set_config('app.org_id',(select id::text from orgs where slug='acme'),true); update sop_versions set markdown='x'; commit;" 2>&1 | grep -c 'permission denied')" 1
t "app role can't delete history"   "$(psql "$TEST_DATABASE_URL" -tAc "begin; set local role kc_app; select set_config('app.org_id',(select id::text from orgs where slug='acme'),true); delete from sop_versions; commit;" 2>&1 | grep -c 'permission denied')" 1
t "app role can't edit audit log"   "$(psql "$TEST_DATABASE_URL" -tAc "begin; set local role kc_app; select set_config('app.org_id',(select id::text from orgs where slug='acme'),true); update audit_log set action='x'; commit;" 2>&1 | grep -c 'permission denied')" 1
t "app role can't delete audit log" "$(psql "$TEST_DATABASE_URL" -tAc "begin; set local role kc_app; select set_config('app.org_id',(select id::text from orgs where slug='acme'),true); delete from audit_log; commit;" 2>&1 | grep -c 'permission denied')" 1
t "audit: sign-in recorded"         "$(db "select count(*)>0 from audit_log l join orgs o on o.id=l.org_id where o.slug='acme' and action='login' and actor_name='Sam'")" t
t "audit: approval recorded"        "$(db "select count(*) from audit_log where action='sop.approve' and target='$SOP'")" 1
t "audit: team add recorded"        "$(db "select count(*) from audit_log where action='user.add' and detail->>'name'='Ivy'")" 1
t "audit: import recorded"          "$(db "select count(*)>0 from audit_log where action='assets.import'")" t
t "audit page for supervisors"      "$(code $A sup.jar $U/audit)" 200
t "audit page shows approvals"      "$(api $A sup.jar $U/audit | grep -c 'sop.approve')" 1
t "interviewer can't open audit"    "$(code $A iv.jar $U/audit)" 307
t "other org's audit is its own"    "$(api $B bsup.jar $U/audit | grep -c 'sop.approve')" 0

echo "== transcription and audio"
printf 'RIFFfakeaudiobytes' > clip.webm
tr_(){ curl -s -H "Host: $1" -H "Cookie: kc_session=$(cat $2)" -H "Content-Type: ${4:-audio/webm}" --data-binary @clip.webm "$U/api/transcribe?sessionId=$3"; }
t "server transcription flag on"    "$(api $A iv.jar "$U/api/interview?sessionId=$SID" | js '["features"]["transcribe"]')" True
t "transcribes a clip"              "$(tr_ $A iv.jar $SID | js '["text"]')" "mock transcript of the pump reset"
t "registry tags sent as a vocabulary hint" "$(grep -c 'ELM-LS-1' "$MOCKLOG.tr")" 1
t "not audio is refused"            "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $A" -H "Cookie: kc_session=$(cat iv.jar)" -H 'Content-Type: text/plain' --data-binary @clip.webm "$U/api/transcribe?sessionId=$SID")" 400
t "empty body refused"              "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $A" -H "Cookie: kc_session=$(cat iv.jar)" -H 'Content-Type: audio/webm' --data-binary '' "$U/api/transcribe?sessionId=$SID")" 400
t "bad session id refused"          "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $A" -H "Cookie: kc_session=$(cat iv.jar)" -H 'Content-Type: audio/webm' --data-binary @clip.webm "$U/api/transcribe?sessionId=nope")" 400
t "other org's session refused"     "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $B" -H "Cookie: kc_session=$(cat bsup.jar)" -H 'Content-Type: audio/webm' --data-binary @clip.webm "$U/api/transcribe?sessionId=$SID")" 404
t "crew can't transcribe"           "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $A" -H "Cookie: kc_session=$(cat crew.jar)" -H 'Content-Type: audio/webm' --data-binary @clip.webm "$U/api/transcribe?sessionId=$SID")" 403
t "logged out can't transcribe"     "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $A" -H 'Content-Type: audio/webm' --data-binary @clip.webm "$U/api/transcribe?sessionId=$SID")" 401
t "audio upload: unknown turn"      "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $B" -H "Cookie: kc_session=$(cat bsup.jar)" -H 'Content-Type: audio/webm' --data-binary @clip.webm "$U/api/audio?sessionId=$SID&turnId=$TURN&seq=0")" 404
t "audio upload: no storage set up" "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $A" -H "Cookie: kc_session=$(cat iv.jar)" -H 'Content-Type: audio/webm' --data-binary @clip.webm "$U/api/audio?sessionId=$SID&turnId=$TURN&seq=0")" 501
t "audio play: nothing stored"      "$(code $A iv.jar "$U/api/audio?turnId=$TURN&seq=0")" 404
t "no listen logged for nothing"    "$(db "select count(*) from audit_log where action='audio.play'")" 0
db "insert into turn_audio (org_id, turn_id, seq, path, mime, bytes) select org_id, id, 0, 'orgs/x/a.webm', 'audio/webm', 5 from turns where id=$TURN" >/dev/null
db "insert into turn_audio (org_id, turn_id, seq, path, mime, bytes) select org_id, id, 1, 'orgs/x/b.webm', 'audio/webm', 5 from turns where id=$TURN" >/dev/null
code $A iv.jar "$U/api/audio?turnId=$TURN&seq=1" >/dev/null
t "a listen is logged"              "$(db "select count(*) from audit_log where action='audio.play' and target='$TURN'")" 1
code $A iv.jar -H 'Range: bytes=500-' "$U/api/audio?turnId=$TURN&seq=1" >/dev/null
t "seeking isn't logged again"      "$(db "select count(*) from audit_log where action='audio.play' and target='$TURN'")" 1
t "other org can't play it"         "$(code $B bsup.jar "$U/api/audio?turnId=$TURN&seq=1")" 404
t "report shows both clips"         "$(api $A sup.jar $U/report/$SID | grep -o '/api/audio?turnId='$TURN'&amp;seq=[01]' | sort -u | wc -l)" 2

echo "== two-step sign-in"
t "temporary password comes first, no nudge yet" "$(api $A sup.jar $U/ | grep -c 'Turn on two-step sign-in')" 0
api $A sup.jar $J -d '{"current":"temp-acme-pass1","next":"acme-new-pass-1"}' $U/api/auth/password >/dev/null
t "supervisor without it sees the nudge" "$(api $A sup.jar $U/ | grep -c 'Turn on two-step sign-in')" 1
BEG=$(api $A sup.jar $J -d '{"action":"begin"}' $U/api/auth/mfa)
SEC=$(echo "$BEG" | js '["secret"]')
t "begin returns a secret"          "${#SEC}" 32
t "begin returns a QR image"        "$(echo "$BEG" | js '["qr"]' | grep -c '<svg')" 1
t "secret isn't stored in the clear" "$(db "select count(*) from users where mfa_secret like '%$SEC%'")" 0
t "not on until confirmed"          "$(db "select mfa_enabled from users where name='Sam'")" f
t "login still needs no code yet"   "$(XFF=10.8.0.1 lg $A x.jar '{"name":"Sam","password":"acme-new-pass-1"}')" 200
t "wrong code doesn't enable"       "$(code $A sup.jar $J -d '{"action":"enable","code":"000000"}' $U/api/auth/mfa)" 400
t "right code enables"              "$(code $A sup.jar $J -d "{\"action\":\"enable\",\"code\":\"$(totp $SEC 0)\"}" $U/api/auth/mfa)" 200
t "now on"                          "$(db "select mfa_enabled from users where name='Sam'")" t
t "nudge gone"                      "$(api $A sup.jar $U/ | grep -c 'Turn on two-step sign-in')" 0
t "password alone asks for a code"  "$(XFF=10.8.0.2 lg $A x.jar '{"name":"Sam","password":"acme-new-pass-1"}')" 200
t "…and says so"                    "$(curl -s -H "Host: $A" -H 'X-Forwarded-For: 10.8.0.2' $J -d '{"name":"Sam","password":"acme-new-pass-1"}' $U/api/auth/login | grep -c '"needCode":true')" 1
rm -f x.jar
t "no session issued without a code" "$(XFF=10.8.0.3 lg $A x.jar '{"name":"Sam","password":"acme-new-pass-1"}' >/dev/null; [ -s x.jar ] && echo issued || echo none)" none
t "wrong password still refused"    "$(XFF=10.8.0.4 lg $A x.jar '{"name":"Sam","password":"nope-nope-nope","code":"123456"}')" 401
t "wrong code refused"              "$(XFF=10.8.0.5 lg $A x.jar '{"name":"Sam","password":"acme-new-pass-1","code":"000000"}')" 401
t "the code used to enable can't be reused" "$(XFF=10.8.0.6 lg $A x.jar "{\"name\":\"Sam\",\"password\":\"acme-new-pass-1\",\"code\":\"$(totp $SEC 0)\"}")" 401
NEXT=$(totp $SEC 1)
t "the next code signs in"          "$(XFF=10.8.0.7 lg $A mfa.jar "{\"name\":\"Sam\",\"password\":\"acme-new-pass-1\",\"code\":\"$NEXT\"}")" 200
t "session works"                   "$(code $A mfa.jar $U/audit)" 200
t "same code twice is refused"      "$(XFF=10.8.0.8 lg $A x.jar "{\"name\":\"Sam\",\"password\":\"acme-new-pass-1\",\"code\":\"$NEXT\"}")" 401
t "wrong codes count toward lockout" "$(db "select count(*)>=3 from login_failures where name_key='sam'")" t
t "a code from another account's secret is useless" "$(XFF=10.8.0.9 lg $A x.jar "{\"name\":\"Sam\",\"password\":\"acme-new-pass-1\",\"code\":\"$(totp ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP 1)\"}")" 401
t "other org's Sam doesn't exist"   "$(XFF=10.8.0.9 lg $B x.jar '{"name":"Sam","password":"acme-new-pass-1"}')" 401
t "turning off needs the password"  "$(code $A mfa.jar $J -d "{\"action\":\"disable\",\"password\":\"wrong\",\"code\":\"$(totp $SEC 1)\"}" $U/api/auth/mfa)" 403
t "audit: enabled"                  "$(db "select count(*) from audit_log where action='mfa.enable'")" 1
# supervisor recovery
api $A sup.jar $J -d '{"action":"begin"}' $U/api/auth/mfa >/dev/null 2>&1
t "can't begin when already on"     "$(code $A mfa.jar $J -d '{"action":"begin"}' $U/api/auth/mfa)" 400
t "team page shows two-step badge for Sam" "$(api $A mfa.jar $U/team | grep -o 'badge">two-step' | wc -l)" 1
IVY=$(db "select id from users where name='Ivy'"); CAL=$(db "select id from users where name='Cal'"); SAM=$(db "select id from users where name='Sam'")
t "interviewer can't reset others"  "$(code $A iv.jar -X PATCH $J -d "{\"id\":$CAL,\"action\":\"reset_password\",\"password\":\"another-pass-123\"}" $U/api/users)" 403
t "can't reset yourself here"       "$(code $A mfa.jar -X PATCH $J -d "{\"id\":$SAM,\"action\":\"reset_mfa\"}" $U/api/users)" 400
t "other org can't reset this user" "$(code $B bsup.jar -X PATCH $J -d "{\"id\":$IVY,\"action\":\"reset_password\",\"password\":\"hijack-pass-1234\"}" $U/api/users)" 404
t "short temporary password refused" "$(code $A mfa.jar -X PATCH $J -d "{\"id\":$IVY,\"action\":\"reset_password\",\"password\":\"short\"}" $U/api/users)" 400
t "reset password"                  "$(code $A mfa.jar -X PATCH $J -d "{\"id\":$IVY,\"action\":\"reset_password\",\"password\":\"fresh-temp-pass-9\"}" $U/api/users)" 200
t "old password no longer works"    "$(XFF=10.8.1.1 lg $A x.jar '{"name":"Ivy","password":"ivy-password-123"}')" 401
t "new temporary password works"    "$(XFF=10.8.1.2 lg $A iv2.jar '{"name":"Ivy","password":"fresh-temp-pass-9"}')" 200
t "they're asked to change it"      "$(api $A iv2.jar $U/ | grep -c 'Change your temporary password')" 1
# Ivy turns on two-step, loses the phone, supervisor resets
IB=$(api $A iv2.jar $J -d '{"action":"begin"}' $U/api/auth/mfa); ISEC=$(echo "$IB" | js '["secret"]')
api $A iv2.jar $J -d "{\"action\":\"enable\",\"code\":\"$(totp $ISEC 0)\"}" $U/api/auth/mfa >/dev/null
t "Ivy now needs a code"            "$(XFF=10.8.1.3 lg $A x.jar '{"name":"Ivy","password":"fresh-temp-pass-9"}' >/dev/null; db "select mfa_enabled from users where name='Ivy'")" t
t "supervisor resets her two-step"  "$(code $A mfa.jar -X PATCH $J -d "{\"id\":$IVY,\"action\":\"reset_mfa\"}" $U/api/users)" 200
t "secret erased"                   "$(db "select mfa_secret is null and not mfa_enabled from users where name='Ivy'")" t
t "she can sign in with just a password" "$(XFF=10.8.1.4 lg $A x.jar '{"name":"Ivy","password":"fresh-temp-pass-9"}')" 200
t "audit: both resets recorded"     "$(db "select count(*) from audit_log where action in ('user.reset_password','user.reset_mfa')")" 2
t "a just-used code can't turn it off" "$(code $A mfa.jar $J -d "{\"action\":\"disable\",\"password\":\"acme-new-pass-1\",\"code\":\"$(totp $SEC 1)\"}" $U/api/auth/mfa)" 403
db "update users set mfa_last_step = mfa_last_step - 5 where name='Sam'" >/dev/null   # pretend a few minutes passed
t "password + fresh code turns it off" "$(code $A mfa.jar $J -d "{\"action\":\"disable\",\"password\":\"acme-new-pass-1\",\"code\":\"$(totp $SEC 1)\"}" $U/api/auth/mfa)" 200
t "Sam signs in with a password again" "$(XFF=10.8.2.1 lg $A x.jar '{"name":"Sam","password":"acme-new-pass-1"}')" 200

echo; echo "PASSED $pass, FAILED $fail"
[ "$fail" -eq 0 ]
