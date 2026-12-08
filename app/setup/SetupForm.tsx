"use client";
import { useState } from "react";
import { post } from "@/lib/fetch";

export default function SetupForm() {
  const [f, setF] = useState({ name: "", password: "", code: "" }); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function go() {
    if (busy) return;
    if (!f.name.trim() || f.password.length < 10 || !f.code) return setErr("Fill in all three fields. The password needs at least 10 characters.");
    setBusy(true); setErr("");
    const { ok, data } = await post("/api/auth/setup", f);
    if (ok) { window.location.href = "/"; return; }
    setBusy(false); setErr(data.error || "Setup failed. Try again.");
  }
  return (<>
    <label htmlFor="n">Your name</label><input id="n" value={f.name} onChange={set("name")} />
    <label htmlFor="p">Password (10+ characters)</label><input id="p" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} />
    <label htmlFor="c">Setup code</label><input id="c" type="password" value={f.code} onChange={set("code")} />
    {err && <p className="err">{err}</p>}
    <div className="row"><button onClick={go} disabled={busy}>{busy ? "Creating…" : "Create supervisor account"}</button></div>
  </>);
}
