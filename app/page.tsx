"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

export default function Start() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", role: "", department: "", years: "", topic: "", consent: false });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function start() {
    if (busy) return;
    if (!f.name) return setErr("Enter the employee's name.");
    if (!f.consent) return setErr("Confirm the employee agreed to be recorded.");
    setBusy(true); setErr("");
    const { ok, data } = await post("/api/sessions", f);
    if (ok) return router.push(`/interview/${data.id}`);
    setBusy(false); setErr(data.error || "The session didn’t start. Try again.");
  }
  return (<>
    <h1>Before you go, show us how it’s done.</h1>
    <p className="lede">A guided conversation that turns years on the job into procedures the next crew can follow.</p>
    <label htmlFor="n">Employee name</label><input id="n" value={f.name} onChange={set("name")} />
    <label htmlFor="r">Role</label><input id="r" placeholder="Water distribution operator" value={f.role} onChange={set("role")} />
    <label htmlFor="d">Department</label><input id="d" value={f.department} onChange={set("department")} />
    <label htmlFor="y">Years on the job</label><input id="y" inputMode="numeric" value={f.years} onChange={set("years")} />
    <label htmlFor="t">What should today’s session focus on?</label><input id="t" placeholder="Lift stations, snow routes, hydrant flushing…" value={f.topic} onChange={set("topic")} />
    <label><input type="checkbox" style={{ width: "auto", marginRight: 8 }} checked={f.consent} onChange={set("consent")} />The employee agreed to have this conversation recorded and saved.</label>
    {err && <p className="err">{err}</p>}
    <div className="row"><button onClick={start} disabled={busy}>{busy ? "Starting…" : "Start interview"}</button></div>
  </>);
}
