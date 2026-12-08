import { sql } from "@/lib/db";
import { handle } from "@/lib/api";
import { startSession, verifyPassword, DUMMY_HASH } from "@/lib/auth";

export const POST = handle(async (req) => {
  const { name, password } = await req.json();
  const [u] = await sql`select id, password_hash from users where lower(name) = lower(${String(name ?? "").trim()})`;
  // Always run one hash check so response time doesn't reveal whether the name exists.
  const ok = verifyPassword(String(password ?? ""), u?.password_hash ?? DUMMY_HASH) && !!u;
  if (!ok) return Response.json({ error: "Name or password is wrong." }, { status: 401 });
  await startSession(Number(u.id));
  return Response.json({ ok: true });
});
