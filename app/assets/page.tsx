import Link from "next/link";
import { redirect } from "next/navigation";
import { withOrg } from "@/lib/db";
import { currentUser, STAFF } from "@/lib/auth";
import { assetFacts } from "@/lib/assets";
export const dynamic = "force-dynamic";

export default async function Assets() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!STAFF.includes(user.role)) redirect("/");
  const rows = await withOrg(user.orgId, (db) => assetFacts(db));
  // Group names that differ only by case or spacing ("Elm St Lift Station" and "elm st  lift station").
  const groups = new Map<string, { label: string; rows: any[] }>();
  for (const r of rows) {
    const key = r.asset_tag.trim().toLowerCase().replace(/\s+/g, " ");
    const g: { label: string; rows: any[] } = groups.get(key) ?? { label: r.asset_tag.trim(), rows: [] as any[] };
    g.rows.push(r); groups.set(key, g);
  }
  return (<>
    <h1>Assets</h1>
    <p className="lede">Everything employees said about specific equipment, across all interviews. {groups.size} assets, {rows.length} notes.</p>
    {rows.length > 0 && <div className="row"><a className="btn" href="/api/export/assets" download>Download CSV</a></div>}
    {rows.length === 0 && <p>No assets yet. Assets appear when an employee names equipment in an interview.</p>}
    {[...groups.values()].map((g) => (
      <section className="sop" key={g.label}>
        <h2>{g.label} <span className="src">({g.rows.length} {g.rows.length === 1 ? "note" : "notes"})</span></h2>
        <ul>{g.rows.map((r, i) => (
          <li key={i}><span className="badge">{r.type.replace("_", " ")}</span> {r.content}
            <div className="src">{r.employee}, {new Date(r.started_at).toLocaleDateString("en-US")} · {r.task} · <span className={`badge ${r.procedure_status}`}>{r.procedure_status}</span> · <Link href={`/report/${r.session_id}`}>report</Link></div></li>))}
        </ul>
      </section>))}
  </>);
}
