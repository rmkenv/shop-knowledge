import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { withOrg } from "@/lib/db";
import { currentUser } from "@/lib/auth";
export const dynamic = "force-dynamic";

// Every saved state of a procedure, newest first. Rows are never edited or deleted.
export default async function History({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "crew") redirect("/");
  const { id } = await params;
  const sopId = Number(id);
  if (!Number.isInteger(sopId)) notFound();
  const data = await withOrg(user.orgId, async (db) => {
    const [p] = await db`select task, session_id from sops where id = ${sopId}`;
    if (!p) return null;
    return { p, vs: await db`select id, version, action, actor, status, markdown, created_at from sop_versions where sop_id = ${sopId} order by id desc` };
  });
  if (!data) notFound();
  return (<>
    <h1>History: {data.p.task}</h1>
    <p className="lede"><Link href={`/report/${data.p.session_id}`}>Back to report</Link></p>
    {data.vs.map((v) => (
      <details className="sop" key={v.id}>
        <summary><b>Version {v.version}</b> · {v.action}{v.actor ? ` by ${v.actor}` : ""} · {new Date(v.created_at).toLocaleString("en-US")} · <span className={`badge ${v.status}`}>{v.status}</span></summary>
        <pre style={{ whiteSpace: "pre-wrap" }}>{v.markdown}</pre>
      </details>))}
  </>);
}
