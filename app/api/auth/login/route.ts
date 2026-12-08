import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { requireOrg } from "@/lib/tenant";
import { audit } from "@/lib/audit";
import { unseal } from "@/lib/crypto";
import { verifyCode } from "@/lib/totp";
import { startSession, verifyPassword, DUMMY_HASH } from "@/lib/auth";

export const POST = handle(async (req) => {
  const org = await requireOrg();
  const { name, password, code } = await req.json();
  // Lockout: too many recent failures for this name from this address, or from this address overall.
  const nameKey = String(name ?? "").trim().toLowerCase().slice(0, 100);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const [{ byName, byIp }] = await withOrg(org.id, (db) => db`select
    count(*) filter (where name_key = ${nameKey})::int "byName", count(*)::int "byIp"
    from login_failures where ip = ${ip} and created_at > now() - interval '15 minutes'`);
  if (byName >= 8 || byIp >= 30) throw new HttpError(429, "Too many failed attempts. Wait 15 minutes and try again.");
  // Row-level security means only this org's users can match, so the same name in another org is a different person.
  const [u] = await withOrg(org.id, (db) => db`select id, password_hash, mfa_enabled, mfa_secret, mfa_last_step from users where lower(name) = lower(${String(name ?? "").trim()})`);
  // Always run one hash check so response time doesn't reveal whether the name exists.
  const ok = verifyPassword(String(password ?? ""), u?.password_hash ?? DUMMY_HASH) && !!u;
  if (!ok) {
    await withOrg(org.id, async (db) => {
      await db`insert into login_failures (name_key, ip) values (${nameKey}, ${ip})`;
      await db`delete from login_failures where created_at < now() - interval '1 day'`;
    });
    return Response.json({ error: "Name or password is wrong." }, { status: 401 });
  }
  if (u.mfa_enabled) {
    // Password was right; now ask for the six-digit code. Asking isn't a failure, a wrong code is.
    if (!String(code ?? "").trim()) return Response.json({ needCode: true });
    const step = verifyCode(unseal(u.mfa_secret), String(code), u.mfa_last_step == null ? null : Number(u.mfa_last_step));
    // Compare-and-set so the same code can't be used twice, even by two requests at once.
    const used = step == null ? [] : await withOrg(org.id, (db) => db`update users set mfa_last_step = ${step} where id = ${u.id} and (mfa_last_step is null or mfa_last_step < ${step}) returning id`);
    if (!used.length) {
      await withOrg(org.id, (db) => db`insert into login_failures (name_key, ip) values (${nameKey}, ${ip})`);
      return Response.json({ error: "That code is wrong or was already used. Wait for the next one.", needCode: true }, { status: 401 });
    }
  }
  await withOrg(org.id, async (db) => {
    await db`delete from login_failures where name_key = ${nameKey} and ip = ${ip}`;
    await audit(db, { id: Number(u.id), name: String(name).trim() }, "login", u.id);
  });
  await startSession(Number(u.id), org.id);
  return Response.json({ ok: true });
});
