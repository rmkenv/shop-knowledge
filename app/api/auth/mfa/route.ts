import QRCode from "qrcode";
import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { requireUser, verifyPassword } from "@/lib/auth";
import { requireOrg } from "@/lib/tenant";
import { seal, unseal } from "@/lib/crypto";
import { newSecret, otpauthUrl, verifyCode } from "@/lib/totp";
import { audit } from "@/lib/audit";

// Two-step sign-in with an authenticator app. begin → show QR → enable (confirm a code) → later, disable (password + code).
export const POST = handle(async (req) => {
  const me = await requireUser();
  const org = await requireOrg();
  const b = await req.json();
  const [u] = await withOrg(me.orgId, (db) => db`select password_hash, mfa_secret, mfa_enabled, mfa_last_step from users where id = ${me.id}`);
  if (!u) throw new HttpError(401, "Sign in to continue.");

  if (b.action === "begin") {
    if (u.mfa_enabled) throw new HttpError(400, "Two-step sign-in is already on.");
    const secret = newSecret();
    await withOrg(me.orgId, (db) => db`update users set mfa_secret = ${seal(secret)}, mfa_enabled = false, mfa_last_step = null where id = ${me.id}`);
    const url = otpauthUrl(secret, me.name, org.name);
    return Response.json({ secret, qr: await QRCode.toString(url, { type: "svg", margin: 1, width: 200 }) });
  }
  if (b.action === "enable") {
    if (u.mfa_enabled || !u.mfa_secret) throw new HttpError(400, "Start setup first.");
    const step = verifyCode(unseal(u.mfa_secret), String(b.code ?? ""), null);
    if (step == null) throw new HttpError(400, "That code isn't right. Check the time on your phone and try the next code.");
    await withOrg(me.orgId, async (db) => {
      await db`update users set mfa_enabled = true, mfa_last_step = ${step} where id = ${me.id}`;
      await audit(db, me, "mfa.enable", me.id);
    });
    return Response.json({ ok: true });
  }
  if (b.action === "disable") {
    if (!u.mfa_enabled) throw new HttpError(400, "Two-step sign-in is already off.");
    if (!verifyPassword(String(b.password ?? ""), u.password_hash)) throw new HttpError(403, "Your password is wrong.");
    const step = verifyCode(unseal(u.mfa_secret), String(b.code ?? ""), u.mfa_last_step == null ? null : Number(u.mfa_last_step));
    if (step == null) throw new HttpError(403, "That code isn't right or was already used. Wait for the next one.");
    await withOrg(me.orgId, async (db) => {
      await db`update users set mfa_enabled = false, mfa_secret = null, mfa_last_step = null where id = ${me.id}`;
      await audit(db, me, "mfa.disable", me.id);
    });
    return Response.json({ ok: true });
  }
  throw new HttpError(400, "Unknown action.");
});
