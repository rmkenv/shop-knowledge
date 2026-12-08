import { redirect, notFound } from "next/navigation";
import { withOrg } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { isUuid } from "@/lib/api";
import Chat from "@/components/Chat";
import SopReview from "@/components/SopReview";
export const dynamic = "force-dynamic";

export default async function Report({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const crew = user.role === "crew";
  const data = await withOrg(user.orgId, async (db) => {
    const [s] = await db`select e.name, e.role, s.topic from sessions s join employees e on e.id = s.employee_id where s.id = ${id}`;
    if (!s) return null;
    const sops = crew
      ? await db`select id, task, markdown, status, version, approver, edited_by, source_fact_ids from sops where session_id = ${id} and status = 'approved' order by task`
      : await db`select id, task, markdown, status, version, approver, edited_by, source_fact_ids from sops where session_id = ${id} order by task`;
    // Employee quotes behind each procedure, with whether audio exists, for the supervisor to verify against.
    const quotes = crew ? [] : await db`select f.id fact_id, t.id turn_id, t.text, (select count(*) from turn_audio a where a.turn_id = t.id)::int clips from facts f join turns t on t.id = f.turn_id where f.session_id = ${id}`;
    const assets = crew ? [] : await db`select asset_tag, count(*)::int n from facts where session_id = ${id} and asset_tag is not null group by asset_tag order by n desc`;
    return { s, sops, quotes, assets };
  });
  if (!data) notFound();
  const { s, sops, quotes, assets } = data;
  if (crew && sops.length === 0) notFound();
  const approved = sops.filter((p) => p.status === "approved").length;
  const canReview = user.role === "supervisor";

  return (<>
    <h1>{crew ? `Approved procedures: ${s.topic || s.name}` : `What ${s.name} knows about ${s.topic || "the job"}`}</h1>
    <p className="lede">{crew ? `From ${s.name}${s.role ? `, ${s.role}` : ""}. Reviewed and approved by a supervisor.`
      : `${s.role ?? ""} ${s.role ? "· " : ""}${approved} of ${sops.length} procedures approved, ${assets.length} assets mentioned. ${canReview ? "Review each draft before the crew uses it." : "A supervisor reviews drafts before the crew can see them."}`}</p>
    <h2>Ask about {crew ? "these procedures" : "this report"}</h2><Chat sessionId={id} />
    <h2>{crew ? "Procedures" : "Draft procedures"}</h2>
    {sops.length === 0 && <p>No procedures yet. Finish the interview to draft them.</p>}
    {sops.map((p) => {
      const ids = new Set((p.source_fact_ids ?? []).map(Number));
      const seen = new Set<number>();
      const qs = quotes.filter((q) => ids.has(Number(q.fact_id)) && !seen.has(Number(q.turn_id)) && seen.add(Number(q.turn_id)))
        .map((q) => ({ turnId: Number(q.turn_id), text: q.text as string, clips: Number(q.clips) }));
      return <SopReview key={p.id} sopId={Number(p.id)} task={p.task} markdown={p.markdown} status={p.status} approver={p.approver} editedBy={p.edited_by} version={p.version} quotes={qs} canReview={canReview} />;
    })}
    {assets.length > 0 && <><h2>Assets mentioned</h2><ul>{assets.map((f) => <li key={f.asset_tag}>{f.asset_tag} ({f.n} notes)</li>)}</ul></>}
  </>);
}
