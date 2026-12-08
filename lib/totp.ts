import { createHmac, randomBytes } from "node:crypto";

// RFC 6238 time-based codes (SHA-1, 6 digits, 30 s), compatible with Google/Microsoft Authenticator, 1Password, etc.
const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const newSecret = () => {
  const b = randomBytes(20); let bits = "", out = "";
  for (const x of b) bits += x.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5), 2)];
  return out;
};
const decode = (s: string) => {
  let bits = ""; for (const ch of s.replace(/=+$/, "").toUpperCase()) { const v = A.indexOf(ch); if (v < 0) throw new Error("bad base32"); bits += v.toString(2).padStart(5, "0"); }
  const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
};
export const codeAt = (secret: string, step: number) => {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
};
// Returns the matching time step (so the caller can refuse to accept the same code twice), or null.
export function verifyCode(secret: string, code: string, lastStep: number | null, now = Date.now()) {
  const c = String(code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const cur = Math.floor(now / 30000);
  for (const d of [0, -1, 1]) {
    const step = cur + d;
    if (lastStep != null && step <= lastStep) continue;
    if (codeAt(secret, step) === c) return step;
  }
  return null;
}
export const otpauthUrl = (secret: string, account: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
