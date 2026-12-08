import { redirect } from "next/navigation";
import { withOrg } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import TeamForm from "./TeamForm";
export const dynamic = "force-dynamic";

export default async function Team() {
  const me = await currentUser();
  if (!me) redirect("/login");
  if (me.role !== "supervisor") redirect("/");
  const users = await withOrg(me.orgId, (db) => db`select id, name, role, mfa_enabled from users order by name`);
  return (<>
    <h1>Team</h1>
    <p className="lede">Interviewers run sessions. Supervisors approve procedures and manage the team. Crew can read approved procedures and ask questions about them.</p>
    <TeamForm users={users.map((u) => ({ id: Number(u.id), name: u.name, role: u.role, mfa: u.mfa_enabled }))} meId={me.id} />
  </>);
}
