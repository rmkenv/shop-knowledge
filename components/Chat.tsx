"use client";
import { useState } from "react";
import { post } from "@/lib/fetch";
type Msg = { role: "user" | "assistant"; content: string; sources?: { doc: string; quote: string }[] };

export default function Chat({ sessionId }: { sessionId: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]); const [q, setQ] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  async function ask() {
    if (busy) return;
    if (!q.trim()) return setErr("Type a question first.");
    const next: Msg[] = [...msgs, { role: "user", content: q }]; setMsgs(next); setQ(""); setBusy(true); setErr("");
    const { ok, data: d } = await post("/api/chat", { sessionId, messages: next.map(({ role, content }) => ({ role, content })) });
    setBusy(false);
    if (ok) return setMsgs([...next, { role: "assistant", content: d.text, sources: d.sources }]);
    setMsgs(msgs); setQ(q); setErr("No answer came back. Try asking again.");
  }
  return (<div>
    {msgs.map((m, i) => <div key={i}><p><b>{m.role === "user" ? "You" : "Answer"}:</b> {m.content}</p>
      {m.sources?.map((s, j) => <p className="src" key={j}>{s.doc}: “{s.quote}”</p>)}</div>)}
    <label htmlFor="cq">Question</label>
    <input id="cq" value={q} placeholder="How do you reset the pump at the Elm St lift station?" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} />
    {err && <p className="err">{err}</p>}
    <div className="row"><button onClick={ask} disabled={busy}>{busy ? "Looking it up…" : "Ask"}</button></div>
  </div>);
}
