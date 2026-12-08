import { withOrg } from "@/lib/db";
import { handle } from "@/lib/api";
import { requireOrg } from "@/lib/tenant";
import { startSession, verifyPassword, DUMMY_HASH } from "@/lib/auth";

export const POST = handle(async (req) => {
  const org = await requireOrg();
  const { name, password } = await req.json();
  // Row-level security means only this org's users can match, so the same name in another org is a different person.
  const [u] = await withOrg(org.id, (db) => db`select id, password_hash from users where lower(name) = lower(${String(name ?? "").trim()})`);
  // Always run one hash check so response time doesn't reveal whether the name exists.
  const ok = verifyPassword(String(password ?? ""), u?.password_hash ?? DUMMY_HASH) && !!u;
  if (!ok) return Response.json({ error: "Name or password is wrong." }, { status: 401 });
  await startSession(Number(u.id), org.id);
  return Response.json({ ok: true });
});
