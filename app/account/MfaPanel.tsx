"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

export default function MfaPanel({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState(""); const [pw, setPw] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function act(body: any, done: () => void) {
    if (busy) return; setBusy(true); setErr("");
    const { ok, data } = await post("/api/auth/mfa", body); setBusy(false);
    if (!ok) return setErr(data.error || "That didn’t work. Try again.");
    done();
  }
  if (!enabled && !setup) return (<>
    <p>Ask for a six-digit code from an authenticator app (Microsoft Authenticator, Google Authenticator, 1Password) in addition to your password.</p>
    {err && <p className="err">{err}</p>}
    <div className="row"><button onClick={async () => { setBusy(true); const { ok, data } = await post("/api/auth/mfa", { action: "begin" }); setBusy(false); ok ? setSetup(data) : setErr(data.error || "Setup didn’t start."); }} disabled={busy}>Set up two-step sign-in</button></div>
  </>);
  if (!enabled && setup) return (<>
    <p>Scan this with your authenticator app, then enter the code it shows.</p>
    <div role="img" aria-label="QR code for your authenticator app" style={{ width: 200, background: "#fff" }} dangerouslySetInnerHTML={{ __html: setup.qr }} />
    <p className="src">Can’t scan? Enter this key by hand: <code>{setup.secret}</code></p>
    <label htmlFor="mc">Code</label><input id="mc" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
    {err && <p className="err">{err}</p>}
    <div className="row"><button disabled={busy} onClick={() => act({ action: "enable", code }, () => { setSetup(null); setCode(""); router.refresh(); })}>Turn on</button></div>
  </>);
  return (<>
    <p>Two-step sign-in is <b>on</b>. To turn it off, confirm your password and a current code.</p>
    <label htmlFor="mp">Password</label><input id="mp" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
    <label htmlFor="mc2">Code</label><input id="mc2" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
    {err && <p className="err">{err}</p>}
    <div className="row"><button className="ghost" disabled={busy} onClick={() => act({ action: "disable", password: pw, code }, () => { setPw(""); setCode(""); router.refresh(); })}>Turn off</button></div>
  </>);
}
