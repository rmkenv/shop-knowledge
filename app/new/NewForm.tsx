"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

type Emp = { id: string; name: string; role: string; department: string; years: string | number; sessions: number };

export default function NewForm({ employees, gaps }: { employees: Emp[]; gaps: Record<string, string[]> }) {
  const router = useRouter();
  const [empId, setEmpId] = useState("");
  const [f, setF] = useState({ name: "", role: "", department: "", years: "", topic: "", consent: false });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const emp = employees.find((e) => e.id === empId);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function start() {
    if (busy) return;
    if (!emp && !f.name.trim()) return setErr("Enter the employee's name.");
    if (!f.consent) return setErr("Confirm the employee agreed to be recorded.");
    setBusy(true); setErr("");
    const { ok, data } = await post("/api/sessions", { ...f, employeeId: empId || undefined });
    if (ok) return router.push(`/interview/${data.id}`);
    setBusy(false); setErr(data.error || "The session didn’t start. Try again.");
  }
  return (<>
    {employees.length > 0 && (<>
      <label htmlFor="e">Who is this with?</label>
      <select id="e" value={empId} onChange={(e) => setEmpId(e.target.value)}>
        <option value="">A new employee</option>
        {employees.map((e) => <option key={e.id} value={e.id}>{e.name}{e.sessions ? ` — ${e.sessions} earlier ${e.sessions === 1 ? "session" : "sessions"}` : ""}</option>)}
      </select>
      {emp && (gaps[emp.id]?.length
        ? <div className="src"><b>Still open from earlier sessions:</b><ul>{gaps[emp.id].map((g) => <li key={g}>{g}</li>)}</ul>The interviewer will start with these.</div>
        : <p className="src">Nothing is open from earlier sessions.</p>)}
    </>)}
    {!emp && (<>
      <label htmlFor="n">Employee name</label><input id="n" value={f.name} onChange={set("name")} />
      <label htmlFor="r">Role</label><input id="r" placeholder="Water distribution operator" value={f.role} onChange={set("role")} />
      <label htmlFor="d">Department</label><input id="d" value={f.department} onChange={set("department")} />
      <label htmlFor="y">Years on the job</label><input id="y" inputMode="numeric" value={f.years} onChange={set("years")} />
    </>)}
    <label htmlFor="t">What should today’s session focus on?</label><input id="t" placeholder="Lift stations, snow routes, hydrant flushing…" value={f.topic} onChange={set("topic")} />
    <label><input type="checkbox" style={{ width: "auto", marginRight: 8 }} checked={f.consent} onChange={set("consent")} />The employee agreed to have this conversation recorded and saved.</label>
    {err && <p className="err">{err}</p>}
    <div className="row"><button onClick={start} disabled={busy}>{busy ? "Starting…" : "Start interview"}</button></div>
  </>);
}
