import { redirect } from "next/navigation";
import { withOrg } from "@/lib/db";
import { currentUser, STAFF } from "@/lib/auth";
import NewForm from "./NewForm";
import { gapsFrom } from "@/lib/gaps";
export const dynamic = "force-dynamic";

export default async function New() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!STAFF.includes(user.role)) redirect("/");
  const { emps, drafts } = await withOrg(user.orgId, async (db) => ({
    emps: await db`select e.id, e.name, e.role, e.department, e.years_of_service years,
      (select count(*)::int from sessions s where s.employee_id = e.id) sessions from employees e order by e.name`,
    drafts: await db`select s.employee_id, p.markdown from sops p join sessions s on s.id = p.session_id where p.status <> 'rejected'`,
  }));
  // Open questions stay open until a supervisor resolves the [ask employee] marker in review.
  const gaps: Record<string, string[]> = {};
  for (const e of emps) gaps[e.id] = gapsFrom(drafts.filter((d) => d.employee_id === e.id).map((d) => d.markdown));
  return (<>
    <h1>Before you go, show us how it’s done.</h1>
    <p className="lede">A guided conversation that turns years on the job into procedures the next crew can follow.</p>
    <NewForm gaps={gaps} employees={emps.map((e) => ({ id: e.id, name: e.name, role: e.role ?? "", department: e.department ?? "", years: e.years ?? "", sessions: e.sessions }))} />
  </>);
}
