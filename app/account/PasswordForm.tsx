"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

export default function PasswordForm() {
  const router = useRouter();
  const [f, setF] = useState({ current: "", next: "" }); const [err, setErr] = useState(""); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function go() {
    if (busy) return;
    if (!f.current || f.next.length < 10) return setErr("Enter your current password and a new one of at least 10 characters.");
    setBusy(true); setErr(""); setDone(false);
    const { ok, data } = await post("/api/auth/password", f);
    setBusy(false);
    if (!ok) return setErr(data.error || "The password wasn’t changed. Try again.");
    setF({ current: "", next: "" }); setDone(true); router.refresh();
  }
  return (<>
    <label htmlFor="c">Current password</label><input id="c" type="password" autoComplete="current-password" value={f.current} onChange={set("current")} />
    <label htmlFor="n">New password (10+ characters)</label><input id="n" type="password" autoComplete="new-password" value={f.next} onChange={set("next")} />
    {err && <p className="err">{err}</p>}{done && <p>Password changed.</p>}
    <div className="row"><button onClick={go} disabled={busy}>{busy ? "Saving…" : "Change password"}</button></div>
  </>);
}
