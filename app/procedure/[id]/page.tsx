import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import { withOrg } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { getOrg } from "@/lib/tenant";
import PrintButton from "@/components/PrintButton";
export const dynamic = "force-dynamic";

// One procedure on its own page: clean on a phone, and prints as a one-page handout.
export default async function Procedure({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const sopId = Number(id);
  if (!Number.isInteger(sopId)) notFound();
  const [org, p] = await Promise.all([getOrg(), withOrg(user.orgId, async (db) => (await db`
    select p.task, p.markdown, p.status, p.approver, p.approved_at, p.version, e.name employee, e.role
    from sops p join sessions s on s.id = p.session_id join employees e on e.id = s.employee_id where p.id = ${sopId}`)[0])]);
  if (!p || (user.role === "crew" && p.status !== "approved")) notFound();
  const approved = p.status === "approved";
  return (<article className="handout">
    <p className="src">{org?.name} · Standard operating procedure</p>
    <h1>{p.task}</h1>
    {!approved && <p className="draftmark">DRAFT — {p.status}. Not approved for use.</p>}
    <ReactMarkdown>{p.markdown}</ReactMarkdown>
    <p className="src handout-foot">
      Source: interview with {p.employee}{p.role ? `, ${p.role}` : ""}.{" "}
      {approved ? `Approved by ${p.approver} on ${new Date(p.approved_at).toLocaleDateString("en-US")}.` : "Awaiting supervisor approval."} Version {p.version}.
    </p>
    <div className="row noprint"><PrintButton />{user.role !== "crew" && <Link className="btn" href={`/history/${sopId}`}>History</Link>}</div>
  </article>);
}
