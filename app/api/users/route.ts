import { sql } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { hashPassword, requireUser } from "@/lib/auth";

export const POST = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const { name, role, password } = await req.json();
  if (!String(name ?? "").trim() || String(password ?? "").length < 10) throw new HttpError(400, "Enter a name and a password of at least 10 characters.");
  if (!["interviewer", "supervisor", "crew"].includes(role)) throw new HttpError(400, "Pick a role.");
  try {
    await sql`insert into users (name, role, password_hash) values (${String(name).trim()}, ${role}, ${hashPassword(String(password))})`;
  } catch (e: any) {
    if (String(e?.message).includes("users_name_lower")) throw new HttpError(409, "Someone with that name already exists.");
    throw e;
  }
  console.log(`user created by ${me.name}`);
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req) => {
  const me = await requireUser(["supervisor"]);
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id)) throw new HttpError(400, "Missing user.");
  if (id === me.id) throw new HttpError(400, "You can't remove your own account.");
  await sql`delete from users where id = ${id}`;
  return Response.json({ ok: true });
});
