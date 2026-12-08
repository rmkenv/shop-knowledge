import ReactMarkdown from "react-markdown";
import { sql } from "@/lib/db";
import Chat from "@/components/Chat";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/api";
export const dynamic = "force-dynamic";

export default async function Report({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [s] = await sql`select e.name, e.role, s.topic from sessions s join employees e on e.id = s.employee_id where s.id = ${id}`;
  if (!s) notFound();
  const sops = await sql`select task, markdown, status, version from sops where session_id = ${id} order by task`;
  const facts = await sql`select asset_tag, count(*)::int n from facts where session_id = ${id} and asset_tag is not null group by asset_tag order by n desc`;
  return (<>
    <h1>What {s.name} knows about {s.topic || "the job"}</h1>
    <p className="lede">{s.role}. {sops.length} draft procedures, {facts.length} assets mentioned. Drafts need supervisor review before use.</p>
    <h2>Ask about this report</h2><Chat sessionId={id} />
    <h2>Draft procedures</h2>
    {sops.length === 0 && <p>No procedures yet. Run another interview session to capture more detail.</p>}
    {sops.map((p) => <article className="sop" key={p.task}><ReactMarkdown>{p.markdown}</ReactMarkdown><p className="src">{p.status}, version {p.version}</p></article>)}
    {facts.length > 0 && <><h2>Assets mentioned</h2><ul>{facts.map((f) => <li key={f.asset_tag}>{f.asset_tag} ({f.n} notes)</li>)}</ul></>}
  </>);
}
