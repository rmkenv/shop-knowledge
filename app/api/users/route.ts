import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword, requireUser } from "@/lib/auth";

export const POST = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const { name, role, password } = await req.json();
  if (!String(name ?? "").trim() || String(password ?? "").length < 10) throw new HttpError(400, "Enter a name and a password of at least 10 characters.");
  if (!["interviewer", "supervisor", "crew"].includes(role)) throw new HttpError(400, "Pick a role.");
  try {
    // Starting passwords are temporary: the person is nudged to change theirs on first sign-in.
    await withOrg(me.orgId, async (db) => {
      const [u] = await db`insert into users (name, role, password_hash, must_change_password) values (${String(name).trim()}, ${role}, ${hashPassword(String(password))}, true) returning id`;
      await audit(db, me, "user.add", u.id, { name: String(name).trim(), role });
    });
  } catch (e: any) {
    if (String(e?.message).includes("users_org_name_lower")) throw new HttpError(409, "Someone with that name already exists.");
    throw e;
  }
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id)) throw new HttpError(400, "Missing user.");
  if (id === me.id) throw new HttpError(400, "You can't remove your own account.");
  const gone = await withOrg(me.orgId, async (db) => {
    const g = await db`delete from users where id = ${id} returning id, name`;
    if (g.length) await audit(db, me, "user.remove", id, { name: g[0].name });
    return g;
  });
  if (!gone.length) throw new HttpError(404, "That person isn't on this team.");
  return Response.json({ ok: true });
});

// Supervisor recovery: set a new temporary password, or switch off someone's two-step sign-in (lost phone).
export const PATCH = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const { id, action, password } = await req.json();
  const uid = Number(id);
  if (!Number.isInteger(uid)) throw new HttpError(400, "Missing user.");
  if (uid === me.id) throw new HttpError(400, "Use your account page to change your own sign-in.");
  const done = await withOrg(me.orgId, async (db) => {
    if (action === "reset_password") {
      if (String(password ?? "").length < 10) throw new HttpError(400, "The temporary password needs at least 10 characters.");
      const r = await db`update users set password_hash = ${hashPassword(String(password))}, must_change_password = true where id = ${uid} returning name`;
      if (r.length) await audit(db, me, "user.reset_password", uid, { name: r[0].name });
      return r;
    }
    if (action === "reset_mfa") {
      const r = await db`update users set mfa_enabled = false, mfa_secret = null, mfa_last_step = null where id = ${uid} returning name`;
      if (r.length) await audit(db, me, "user.reset_mfa", uid, { name: r[0].name });
      return r;
    }
    throw new HttpError(400, "Unknown action.");
  });
  if (!done.length) throw new HttpError(404, "That person isn't on this team.");
  return Response.json({ ok: true });
});
