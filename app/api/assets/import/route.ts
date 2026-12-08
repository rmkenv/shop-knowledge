import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { parseCsv } from "@/lib/csvparse";
import { audit } from "@/lib/audit";
import { loadRegistry, linkFacts } from "@/lib/registry";

const HEAD: Record<string, string> = { tag: "tag", "asset tag": "tag", "asset id": "tag", id: "tag", "asset number": "tag", name: "name", description: "name", "asset name": "name",
  location: "location", building: "location", category: "category", type: "category", class: "category", aliases: "aliases", alias: "aliases", "also called": "aliases" };

// Supervisor uploads the CSV text (exported from their CMMS or a spreadsheet). Existing tags are updated, new ones added.
export const POST = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const { csv } = await req.json();
  if (typeof csv !== "string" || !csv.trim()) throw new HttpError(400, "Choose a CSV file.");
  if (csv.length > 2_000_000) throw new HttpError(413, "That file is too large. Split it into smaller files.");
  const rows = parseCsv(csv);
  const cols = (rows[0] ?? []).map((h) => HEAD[h.toLowerCase()] ?? null);
  const idx = (k: string) => cols.indexOf(k);
  if (idx("tag") < 0) throw new HttpError(400, "The first row must be headings, and one must be \"tag\" (or asset id). Optional: name, location, category, aliases.");
  const seen = new Set<string>(); const items: any[] = []; let skipped = 0;
  for (const r of rows.slice(1)) {
    const tag = (r[idx("tag")] ?? "").trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) { skipped++; continue; }
    seen.add(key);
    const g = (k: string) => (idx(k) >= 0 ? (r[idx(k)] ?? "").trim() || null : null);
    items.push({ tag, name: g("name"), location: g("location"), category: g("category"), aliases: (g("aliases") ?? "").split("|").map((x) => x.trim()).filter(Boolean) });
  }
  if (!items.length) throw new HttpError(400, "No assets found in that file.");
  if (items.length > 20000) throw new HttpError(413, "More than 20,000 assets in one file. Split it.");
  const out = await withOrg(me.orgId, async (db) => {
    const before = (await db`select count(*)::int n from assets`)[0].n;
    await db`insert into assets (tag, name, location, category, aliases)
      select x.tag, x.name, x.location, x.category, coalesce(x.aliases, '{}')
      from jsonb_to_recordset(${JSON.stringify(items)}::jsonb) as x(tag text, name text, location text, category text, aliases text[])
      on conflict (org_id, lower(tag)) do update set
        name = coalesce(excluded.name, assets.name), location = coalesce(excluded.location, assets.location),
        category = coalesce(excluded.category, assets.category),
        aliases = case when cardinality(excluded.aliases) > 0 then excluded.aliases else assets.aliases end`;
    const after = (await db`select count(*)::int n from assets`)[0].n;
    // Facts recorded before the registry existed (or before this import) get linked now.
    const linked = await linkFacts(db, await loadRegistry(db));
    await audit(db, me, "assets.import", null, { rows: items.length, added: after - before, linked });
    return { total: items.length, added: after - before, updated: items.length - (after - before), skipped, linked };
  });
  return Response.json({ ok: true, ...out });
});
