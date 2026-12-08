"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

export default function ImportForm() {
  const router = useRouter(); const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f || busy) return;
    setBusy(true); setErr(""); setMsg("");
    const { ok, data } = await post("/api/assets/import", { csv: await f.text() });
    setBusy(false);
    if (!ok) return setErr(data.error || "The file wasn’t imported.");
    setMsg(`${data.added} added, ${data.updated} updated${data.skipped ? `, ${data.skipped} rows skipped` : ""}. ${data.linked} earlier notes linked.`);
    router.refresh();
  }
  return (<div className="sop">
    <h2>Asset registry</h2>
    <p className="src">Upload a CSV with a heading row. Required: <b>tag</b> (or asset id). Optional: name, location, category, aliases (separate several with |). Uploading again updates matching tags.</p>
    <input type="file" accept=".csv,text/csv" onChange={pick} disabled={busy} aria-label="Asset registry CSV" />
    {busy && <p>Importing…</p>}{msg && <p role="status">{msg}</p>}{err && <p className="err">{err}</p>}
  </div>);
}
