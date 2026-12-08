// Creates a customer organization and its first supervisor.
//   DATABASE_URL=... node scripts/create-org.mjs <slug> "<Organization name>" "<Supervisor name>" "<temporary password>"
// The supervisor is asked to change the temporary password on first sign-in.
import pg from "pg";
import { randomBytes, scryptSync } from "node:crypto";

const [slug, orgName, adminName, tempPw] = process.argv.slice(2);
const RESERVED = ["admin", "www", "api", "app", "platform", "localhost", "default"];
const fail = (m) => { console.error(m); process.exit(1); };

if (!slug || !orgName || !adminName || !tempPw) fail('Usage: node scripts/create-org.mjs <slug> "<Organization name>" "<Supervisor name>" "<temporary password>"');
if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) fail("Slug must be 2-41 characters: lowercase letters, digits and hyphens, starting with a letter or digit.");
if (RESERVED.includes(slug)) fail(`"${slug}" is reserved. Pick another slug.`);
if (tempPw.length < 10) fail("The temporary password needs at least 10 characters.");
if (!process.env.DATABASE_URL) fail("Set DATABASE_URL first.");

const salt = randomBytes(16).toString("hex");
const hash = `${salt}:${scryptSync(tempPw, salt, 64).toString("hex")}`;
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try {
  await c.query("begin");
  const { rows: [org] } = await c.query("insert into orgs (slug, name) values ($1, $2) returning id", [slug, orgName]);
  await c.query("insert into users (org_id, name, role, password_hash, must_change_password) values ($1, $2, 'supervisor', $3, true)", [org.id, adminName, hash]);
  await c.query("commit");
  console.log(`Created "${orgName}" (${slug}) with supervisor "${adminName}".`);
  console.log(`Address: https://${slug}.${process.env.ROOT_DOMAIN || "<your-root-domain>"}`);
} catch (e) {
  await c.query("rollback").catch(() => {});
  fail(e.code === "23505" ? `An organization with slug "${slug}" already exists.` : `Failed: ${e.message}`);
} finally { await c.end(); }
