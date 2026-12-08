"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

export default function TeamForm({ users, meId }: { users: { id: number; name: string; role: string; mfa: boolean }[]; meId: number }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", role: "interviewer", password: "" }); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function add() {
    if (busy) return;
    if (!f.name.trim() || f.password.length < 10) return setErr("Enter a name and a password of at least 10 characters.");
    setBusy(true); setErr("");
    const { ok, data } = await post("/api/users", f);
    setBusy(false);
    if (!ok) return setErr(data.error || "The person wasn’t added. Try again.");
    setF({ name: "", role: f.role, password: "" }); router.refresh();
  }
  async function remove(id: number, name: string) {
    if (!window.confirm(`Remove ${name}? They’ll be signed out right away.`)) return;
    const r = await fetch(`/api/users?id=${id}`, { method: "DELETE" });
    if (!r.ok) { const d = await r.json().catch(() => ({})); return setErr(d.error || "The person wasn’t removed."); }
    router.refresh();
  }
  async function reset(id: number, name: string, action: "reset_password" | "reset_mfa") {
    let password: string | undefined;
    if (action === "reset_password") {
      password = window.prompt(`Temporary password for ${name} (10+ characters). They’ll be asked to change it.`) ?? "";
      if (!password) return;
    } else if (!window.confirm(`Turn off ${name}’s two-step sign-in? They can set it up again from their account page.`)) return;
    const r = await fetch("/api/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, password }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setErr(d.error || "That didn’t work.");
    setErr(""); router.refresh();
  }
  return (<>
    <div className="sop">{users.map((u) => (
      <p key={u.id}><b>{u.name}</b> <span className="badge">{u.role}</span>{" "}
        {u.mfa && <span className="badge">two-step</span>}{" "}
        {u.id !== meId && <><button className="ghost small" onClick={() => reset(u.id, u.name, "reset_password")}>Reset password</button>{" "}
          {u.mfa && <><button className="ghost small" onClick={() => reset(u.id, u.name, "reset_mfa")}>Reset two-step</button>{" "}</>}
          <button className="ghost small" onClick={() => remove(u.id, u.name)}>Remove</button></>}</p>))}</div>
    <h2>Add someone</h2>
    <label htmlFor="tn">Name</label><input id="tn" value={f.name} onChange={set("name")} />
    <label htmlFor="tr">Role</label>
    <select id="tr" value={f.role} onChange={set("role")}><option value="interviewer">Interviewer</option><option value="supervisor">Supervisor</option><option value="crew">Crew</option></select>
    <label htmlFor="tp">Starting password (10+ characters)</label><input id="tp" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} />
    {err && <p className="err">{err}</p>}
    <div className="row"><button onClick={add} disabled={busy}>{busy ? "Adding…" : "Add person"}</button></div>
  </>);
}
