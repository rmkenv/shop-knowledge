import { withOrg } from "@/lib/db";
import { handle, HttpError, isUuid } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const DELETE = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const id = new URL(req.url).searchParams.get("id");
  if (!isUuid(id)) throw new HttpError(400, "Missing asset.");
  const gone = await withOrg(me.orgId, async (db) => {
    const g = await db`delete from assets where id = ${id} returning tag`;
    if (g.length) await audit(db, me, "assets.delete", g[0].tag);
    return g;
  });
  if (!gone.length) throw new HttpError(404, "That asset isn't in the registry.");
  return Response.json({ ok: true });
});
