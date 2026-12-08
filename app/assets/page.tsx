import Link from "next/link";
import { redirect } from "next/navigation";
import { withOrg } from "@/lib/db";
import { currentUser, STAFF } from "@/lib/auth";
import { assetFacts } from "@/lib/assets";
import ImportForm from "./ImportForm";
export const dynamic = "force-dynamic";

type G = { label: string; sub?: string; registered: boolean; rows: any[] };
export default async function Assets() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!STAFF.includes(user.role)) redirect("/");
  const { rows, registryCount } = await withOrg(user.orgId, async (db) => ({
    rows: await assetFacts(db), registryCount: (await db`select count(*)::int n from assets`)[0].n as number }));
  // Registered assets group by registry entry; names that don't match any group by case and spacing.
  const groups = new Map<string, G>();
  for (const r of rows) {
    const reg = !!r.asset_id;
    const key = reg ? `r:${r.asset_id}` : "u:" + r.asset_tag.trim().toLowerCase().replace(/\s+/g, " ");
    const g: G = groups.get(key) ?? { label: reg ? r.registry_tag : r.asset_tag.trim(), sub: reg ? [r.registry_name, r.registry_location].filter(Boolean).join(" · ") : undefined, registered: reg, rows: [] };
    g.rows.push(r); groups.set(key, g);
  }
  const all = [...groups.values()];
  const matched = all.filter((g) => g.registered), loose = all.filter((g) => !g.registered);
  const Section = ({ g }: { g: G }) => (
    <section className="sop" key={g.label + g.registered}>
      <h2>{g.label} <span className="src">({g.rows.length} {g.rows.length === 1 ? "note" : "notes"})</span></h2>
      {g.sub && <p className="src">{g.sub}</p>}
      <ul>{g.rows.map((r, i) => (
        <li key={i}><span className="badge">{r.type.replace("_", " ")}</span> {r.content}
          <div className="src">{r.employee}, {new Date(r.started_at).toLocaleDateString("en-US")} · {r.task} · <span className={`badge ${r.procedure_status}`}>{r.procedure_status}</span> · <Link href={`/report/${r.session_id}`}>report</Link>{r.registry_tag && r.asset_tag.trim().toLowerCase() !== r.registry_tag.toLowerCase() ? <> · said “{r.asset_tag.trim()}”</> : null}</div></li>))}
      </ul>
    </section>);
  return (<>
    <h1>Assets</h1>
    <p className="lede">Everything employees said about specific equipment, across all interviews. {registryCount} in the registry · {matched.length} matched · {loose.length} not matched to the registry · {rows.length} notes.</p>
    {user.role === "supervisor" && <ImportForm />}
    {rows.length > 0 && <div className="row"><a className="btn" href="/api/export/assets" download>Download CSV</a></div>}
    {rows.length === 0 && <p>No assets yet. Assets appear when an employee names equipment in an interview.</p>}
    {matched.map((g) => <Section g={g} key={g.label} />)}
    {loose.length > 0 && matched.length > 0 && <h2>Not in the registry</h2>}
    {loose.map((g) => <Section g={g} key={g.label} />)}
  </>);
}
