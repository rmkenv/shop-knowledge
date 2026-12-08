import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { withOrg } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { getOrg } from "@/lib/tenant";
export const dynamic = "force-dynamic";

export default async function Home() {
  const org = await getOrg();
  if (!org) notFound();
  if (org.status !== "active") return <><h1>Workspace suspended</h1><p className="lede">Contact your administrator.</p></>;
  const user = await currentUser();
  if (!user) {
    const [{ n }] = await withOrg(org.id, (db) => db`select count(*)::int n from users`);
    redirect(n === 0 ? "/setup" : "/login");
  }
  const rows = await withOrg(user.orgId, (db) => db`
    select s.id, e.name, e.role, s.topic, s.status, s.started_at,
      (select count(*)::int from turns t where t.session_id = s.id and t.speaker = 'employee') answers,
      (select count(*)::int from sops p where p.session_id = s.id) sops,
      (select count(*)::int from sops p where p.session_id = s.id and p.status = 'approved') approved
    from sessions s join employees e on e.id = s.employee_id order by s.started_at desc limit 100`);
  const list = user.role === "crew" ? rows.filter((r) => r.approved > 0) : rows;
  return (<>
    <h1>{user.role === "crew" ? "Approved procedures" : "Interviews"}</h1>
    {list.length === 0 && <p className="lede">{user.role === "crew" ? "Nothing has been approved yet." : "No interviews yet. Start one from New interview."}</p>}
    {list.map((r) => (
      <div className="sop" key={r.id}>
        <p><b>{r.name}</b>{r.role ? `, ${r.role}` : ""}{r.topic ? ` — ${r.topic}` : ""}</p>
        <p className="src">{new Date(r.started_at).toLocaleDateString("en-US")} · {r.answers} answers · {r.approved} of {r.sops} procedures approved {r.status === "active" && <span className="badge">in progress</span>}</p>
        <div className="row">
          {user.role !== "crew" && r.status === "active" && <Link className="btn" href={`/interview/${r.id}`}>Continue interview</Link>}
          <Link className="btn ghost" href={`/report/${r.id}`}>{user.role === "crew" ? "Open procedures" : "Open report"}</Link>
        </div>
      </div>))}
  </>);
}
