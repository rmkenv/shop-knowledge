import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const POST = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const { sopId, action, markdown } = await req.json();
  const id = Number(sopId);
  if (!Number.isInteger(id)) throw new HttpError(400, "Missing procedure.");
  const row = await withOrg(me.orgId, async (db) => {
    const [cur] = await db`select markdown from sops where id = ${id}`;
    if (!cur) throw new HttpError(404, "Procedure not found.");
    if (action === "save") {
      const text = String(markdown ?? "").trim();
      if (!text) throw new HttpError(400, "The procedure can't be empty.");
      // An edit always sends it back to draft, so edited text is never approved by accident.
      await db`update sops set markdown = ${text}, status = 'draft', approver = null, approved_at = null, edited_by = ${me.name} where id = ${id}`;
    } else if (action === "approve") {
      if (/\[ask employee/i.test(cur.markdown)) throw new HttpError(400, "Resolve the [ask employee] gaps first. Edit them out or fill them in, then approve.");
      await db`update sops set status = 'approved', approver = ${me.name}, approved_at = now() where id = ${id}`;
    } else if (action === "reject") {
      await db`update sops set status = 'rejected', approver = null, approved_at = null where id = ${id}`;
    } else throw new HttpError(400, "Unknown action.");
    return (await db`select status, approver, markdown, edited_by from sops where id = ${id}`)[0];
  });
  return Response.json({ ok: true, ...row });
});
