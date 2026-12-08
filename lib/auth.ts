import { cookies } from "next/headers";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { withOrg } from "./db";
import { getOrg } from "./tenant";
import { HttpError } from "./api";

export type Role = "interviewer" | "supervisor" | "crew";
export type User = { id: number; name: string; role: Role; orgId: string; mustChange: boolean; mfa: boolean };
export const COOKIE = "kc_session";
const MAX_AGE = 60 * 60 * 12;

const secret = () => {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new HttpError(500, "AUTH_SECRET is not set (16+ characters).");
  return s;
};
const b64 = (s: string) => Buffer.from(s).toString("base64url");
const mac = (body: string) => createHmac("sha256", secret()).update(body).digest("base64url");

export function hashPassword(pw: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
}
export function verifyPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  const a = Buffer.from(hash ?? "", "hex"), b = scryptSync(pw, salt ?? "", 64);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const DUMMY_HASH = hashPassword("not-a-real-password");

// The cookie names the org as well as the user, and is only honored on that org's host.
export async function startSession(userId: number, orgId: string) {
  const body = b64(JSON.stringify({ u: userId, o: orgId, exp: Date.now() + MAX_AGE * 1000 }));
  (await cookies()).set(COOKIE, `${body}.${mac(body)}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: MAX_AGE });
}
export async function endSession() { (await cookies()).delete(COOKIE); }

// Looks the user up on every request so a removed user or changed role takes effect immediately.
export async function currentUser(): Promise<User | null> {
  const org = await getOrg();
  if (!org || org.status !== "active") return null;
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [body, sig] = raw.split(".");
  if (!body || !sig) return null;
  const want = mac(body);
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  let p: { u: number; o: string; exp: number };
  try { p = JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return null; }
  if (!p.exp || p.exp < Date.now() || p.o !== org.id) return null;
  const [u] = await withOrg(org.id, (db) => db`select id, name, role, must_change_password, mfa_enabled from users where id = ${p.u}`);
  return u ? { id: Number(u.id), name: u.name, role: u.role, orgId: org.id, mustChange: u.must_change_password, mfa: u.mfa_enabled } : null;
}

export async function requireUser(roles?: Role[]): Promise<User> {
  const u = await currentUser();
  if (!u) throw new HttpError(401, "Sign in to continue.");
  if (roles && !roles.includes(u.role)) throw new HttpError(403, "Your role can't do that.");
  return u;
}
export const STAFF: Role[] = ["interviewer", "supervisor"];
