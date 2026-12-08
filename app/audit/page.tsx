import { redirect } from "next/navigation";
import { withOrg } from "@/lib/db";
import { currentUser } from "@/lib/auth";
export const dynamic = "force-dynamic";

export default async function Audit() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "supervisor") redirect("/");
  const rows = await withOrg(user.orgId, (db) => db`select id, actor_name, action, target, detail, created_at from audit_log order by id desc limit 300`);
  return (<>
    <h1>Activity log</h1>
    <p className="lede">Sign-ins, approvals, edits, team changes, imports and audio playback. This record can’t be edited from the app. Showing the latest {rows.length}.</p>
    <div className="sop"><table style={{ width: "100%", borderCollapse: "collapse" }}>
      <thead><tr><th align="left">When</th><th align="left">Who</th><th align="left">What</th><th align="left">Target</th><th align="left">Detail</th></tr></thead>
      <tbody>{rows.map((r) => (<tr key={r.id}>
        <td>{new Date(r.created_at).toLocaleString("en-US")}</td><td>{r.actor_name ?? "—"}</td><td>{r.action}</td><td>{r.target ?? ""}</td>
        <td className="src">{r.detail ? JSON.stringify(r.detail) : ""}</td></tr>))}</tbody>
    </table></div>
  </>);
}
