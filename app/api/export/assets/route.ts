import { withOrg } from "@/lib/db";
import { handle } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
import { assetFacts } from "@/lib/assets";
import { toCsv } from "@/lib/csv";

export const GET = handle(async () => {
  const user = await requireUser(STAFF);
  const rows = await withOrg(user.orgId, (db) => assetFacts(db));
  const csv = toCsv(
    ["registry_tag", "registry_name", "said_as", "task", "type", "note", "employee", "interviewed_on", "confidence", "procedure_status"],
    rows.map((r) => [r.registry_tag ?? "", r.registry_name ?? "", r.asset_tag.trim(), r.task, r.type, r.content, r.employee, new Date(r.started_at).toISOString().slice(0, 10), r.confidence, r.procedure_status]));
  return new Response(csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="assets-${new Date().toISOString().slice(0, 10)}.csv"`,
    "Cache-Control": "private, no-store",
  } });
});
