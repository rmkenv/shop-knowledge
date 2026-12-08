import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { requireOrg } from "@/lib/tenant";
import { startSession, verifyPassword, DUMMY_HASH } from "@/lib/auth";

export const POST = handle(async (req) => {
  const org = await requireOrg();
  const { name, password } = await req.json();
  // Lockout: too many recent failures for this name from this address, or from this address overall.
  const nameKey = String(name ?? "").trim().toLowerCase().slice(0, 100);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const [{ byName, byIp }] = await withOrg(org.id, (db) => db`select
    count(*) filter (where name_key = ${nameKey})::int "byName", count(*)::int "byIp"
    from login_failures where ip = ${ip} and created_at > now() - interval '15 minutes'`);
  if (byName >= 8 || byIp >= 30) throw new HttpError(429, "Too many failed attempts. Wait 15 minutes and try again.");
  // Row-level security means only this org's users can match, so the same name in another org is a different person.
  const [u] = await withOrg(org.id, (db) => db`select id, password_hash from users where lower(name) = lower(${String(name ?? "").trim()})`);
  // Always run one hash check so response time doesn't reveal whether the name exists.
  const ok = verifyPassword(String(password ?? ""), u?.password_hash ?? DUMMY_HASH) && !!u;
  if (!ok) {
    await withOrg(org.id, async (db) => {
      await db`insert into login_failures (name_key, ip) values (${nameKey}, ${ip})`;
      await db`delete from login_failures where created_at < now() - interval '1 day'`;
    });
    return Response.json({ error: "Name or password is wrong." }, { status: 401 });
  }
  await withOrg(org.id, (db) => db`delete from login_failures where name_key = ${nameKey} and ip = ${ip}`);
  await startSession(Number(u.id), org.id);
  return Response.json({ ok: true });
});
