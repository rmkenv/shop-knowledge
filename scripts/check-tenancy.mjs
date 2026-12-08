// Fails if code reaches tenant data without going through withOrg (lib/db.ts).
// Run in CI: npm run check:tenancy
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["app", "lib", "components", "middleware.ts"];
const ALLOW_UNSCOPED = new Set(["lib/db.ts", "lib/tenant.ts"]);
const ALLOW_PG = new Set(["lib/db.ts"]);
const bad = [];
const walk = (p) => {
  const st = statSync(p);
  if (st.isDirectory()) return readdirSync(p).forEach((f) => walk(join(p, f)));
  if (!/\.(ts|tsx)$/.test(p)) return;
  const src = readFileSync(p, "utf8");
  if (/\bunscoped\b/.test(src) && !ALLOW_UNSCOPED.has(p)) bad.push(`${p}: uses unscoped (only lib/tenant.ts may)`);
  if (/from ["']pg["']/.test(src) && !ALLOW_PG.has(p)) bad.push(`${p}: imports pg directly (use withOrg from lib/db.ts)`);
  if (/\bsql`/.test(src)) bad.push(`${p}: uses a bare sql tag (use withOrg)`);
};
ROOTS.forEach((r) => { try { walk(r); } catch {} });
if (bad.length) { console.error("Tenancy check failed:\n" + bad.join("\n")); process.exit(1); }
console.log("Tenancy check passed.");
