"use client";
import { useState } from "react";
import { post } from "@/lib/fetch";

export default function Login() {
  const [name, setName] = useState(""); const [password, setPassword] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function go() {
    if (busy) return;
    if (!name.trim() || !password) return setErr("Enter your name and password.");
    setBusy(true); setErr("");
    const { ok, data } = await post("/api/auth/login", { name, password });
    if (ok) { window.location.href = "/"; return; }
    setBusy(false); setErr(data.error || "Sign in failed. Try again.");
  }
  return (<>
    <h1>Sign in</h1>
    <label htmlFor="n">Name</label><input id="n" autoComplete="username" value={name} onChange={(e) => setName(e.target.value)} />
    <label htmlFor="p">Password</label><input id="p" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} />
    {err && <p className="err">{err}</p>}
    <div className="row"><button onClick={go} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button></div>
  </>);
}
