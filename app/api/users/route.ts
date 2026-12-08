import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { hashPassword, requireUser } from "@/lib/auth";

export const POST = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const { name, role, password } = await req.json();
  if (!String(name ?? "").trim() || String(password ?? "").length < 10) throw new HttpError(400, "Enter a name and a password of at least 10 characters.");
  if (!["interviewer", "supervisor", "crew"].includes(role)) throw new HttpError(400, "Pick a role.");
  try {
    // Starting passwords are temporary: the person is nudged to change theirs on first sign-in.
    await withOrg(me.orgId, (db) => db`insert into users (name, role, password_hash, must_change_password) values (${String(name).trim()}, ${role}, ${hashPassword(String(password))}, true)`);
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
  const gone = await withOrg(me.orgId, (db) => db`delete from users where id = ${id} returning id`);
  if (!gone.length) throw new HttpError(404, "That person isn't on this team.");
  return Response.json({ ok: true });
});
