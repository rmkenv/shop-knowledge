import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword, requireUser, verifyPassword } from "@/lib/auth";

export const POST = handle(async (req) => {
  const me = await requireUser();
  const { current, next } = await req.json();
  if (String(next ?? "").length < 10) throw new HttpError(400, "The new password needs at least 10 characters.");
  await withOrg(me.orgId, async (db) => {
    const [u] = await db`select password_hash from users where id = ${me.id}`;
    if (!u || !verifyPassword(String(current ?? ""), u.password_hash)) throw new HttpError(403, "Your current password is wrong.");
    await db`update users set password_hash = ${hashPassword(String(next))}, must_change_password = false where id = ${me.id}`;
    await audit(db, me, "password.change", me.id);
  });
  return Response.json({ ok: true });
});
