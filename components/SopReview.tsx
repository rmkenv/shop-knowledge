"use client";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { post } from "@/lib/fetch";

type Quote = { turnId: number; text: string; clips: number };
type Props = { sopId: number; task: string; markdown: string; status: string; approver: string | null; editedBy: string | null; version: number; quotes: Quote[]; canReview: boolean };

export default function SopReview(p: Props) {
  const [md, setMd] = useState(p.markdown); const [status, setStatus] = useState(p.status);
  const [approver, setApprover] = useState(p.approver); const [editedBy, setEditedBy] = useState(p.editedBy);
  const [editing, setEditing] = useState(false); const [draft, setDraft] = useState(p.markdown);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");

  async function act(action: "save" | "approve" | "reject") {
    if (busy) return;
    if (action === "save" && !draft.trim()) return setErr("The procedure can't be empty.");
    setBusy(true); setErr("");
    const { ok, data } = await post("/api/sop/review", { sopId: p.sopId, action, markdown: draft });
    setBusy(false);
    if (!ok) return setErr(data.error || "That didn’t save. Try again.");
    setMd(data.markdown); setStatus(data.status); setApprover(data.approver); setEditedBy(data.edited_by); setEditing(false);
  }
  const gaps = /\[ask employee/i.test(md);
  return (
    <article className="sop">
      <p><span className={`badge ${status}`}>{status}</span>{" "}<a href={`/procedure/${p.sopId}`}>{status === "approved" ? "Print version" : "Preview"}</a>{approver && <span className="src"> approved by {approver}</span>}{editedBy && status !== "approved" && <span className="src"> edited by {editedBy}</span>}</p>
      {editing ? <textarea aria-label={`Edit ${p.task}`} rows={18} value={draft} onChange={(e) => setDraft(e.target.value)} /> : <ReactMarkdown>{md}</ReactMarkdown>}
      {err && <p className="err">{err}</p>}
      {p.canReview && (<div className="row">
        {editing ? (<>
          <button onClick={() => act("save")} disabled={busy}>Save edits</button>
          <button className="ghost" onClick={() => { setEditing(false); setDraft(md); setErr(""); }}>Cancel</button>
        </>) : (<>
          <button onClick={() => act("approve")} disabled={busy || status === "approved"} title={gaps ? "Resolve the [ask employee] gaps first" : undefined}>Approve</button>
          <button className="ghost" onClick={() => { setDraft(md); setEditing(true); }}>Edit</button>
          <button className="ghost" onClick={() => act("reject")} disabled={busy || status === "rejected"}>Reject</button>
        </>)}
      </div>)}
      {p.canReview && p.quotes.length > 0 && (
        <details className="evidence"><summary>What the employee said ({p.quotes.length})</summary>
          {p.quotes.map((q) => (<div key={q.turnId} className="src">“{q.text}”{Array.from({ length: q.clips }, (_, i) => <audio key={i} controls preload="none" src={`/api/audio?turnId=${q.turnId}&seq=${i}`} />)}</div>))}
        </details>)}
    </article>);
}
