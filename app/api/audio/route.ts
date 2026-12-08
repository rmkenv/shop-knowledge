import { put, get } from "@vercel/blob";
import { withOrg } from "@/lib/db";
import { handle, HttpError, isUuid } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
import { audit } from "@/lib/audit";
export const maxDuration = 60;
const MAX = 4 * 1024 * 1024; // Vercel functions accept bodies up to about 4.5 MB

// Save one clip of an answer (an answer can have several). Stored as a private blob, played back only through GET below.
export const POST = handle(async (req) => {
  const user = await requireUser(STAFF);
  const url = new URL(req.url);
  const sessionId = url.searchParams.get("sessionId"); const turnId = Number(url.searchParams.get("turnId"));
  const seq = Number(url.searchParams.get("seq") ?? 0);
  if (!isUuid(sessionId) || !Number.isInteger(turnId) || !Number.isInteger(seq) || seq < 0 || seq > 50) throw new HttpError(400, "Missing session or turn.");
  const [t] = await withOrg(user.orgId, (db) => db`select id from turns where id = ${turnId} and session_id = ${sessionId} and speaker = 'employee'`);
  if (!t) throw new HttpError(404, "Unknown turn.");
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new HttpError(501, "Audio storage isn't set up.");
  const body = await req.arrayBuffer();
  if (!body.byteLength) throw new HttpError(400, "Empty recording.");
  if (body.byteLength > MAX) throw new HttpError(413, "Recording is too long to save.");
  const type = (req.headers.get("content-type") ?? "audio/webm").split(";")[0];
  if (!type.startsWith("audio/")) throw new HttpError(400, "Not an audio file.");
  const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
  const blob = await put(`orgs/${user.orgId}/sessions/${sessionId}/turn-${turnId}-${seq}.${ext}`, Buffer.from(body), { access: "private", contentType: type, addRandomSuffix: true });
  await withOrg(user.orgId, (db) => db`insert into turn_audio (turn_id, seq, path, mime, bytes) values (${turnId}, ${seq}, ${blob.pathname}, ${type}, ${body.byteLength})`);
  return Response.json({ ok: true });
});

export const GET = handle(async (req) => {
  const user = await requireUser(STAFF);
  const p = new URL(req.url).searchParams;
  const turnId = Number(p.get("turnId")); const seq = Number(p.get("seq") ?? 0);
  if (!Number.isInteger(turnId) || !Number.isInteger(seq)) throw new HttpError(400, "Missing turn.");
  const range = req.headers.get("range");
  const [a] = await withOrg(user.orgId, async (db) => {
    const r = await db`select path from turn_audio where turn_id = ${turnId} and seq = ${seq} order by id desc limit 1`;
    // Log a listen once per play, not once per seek.
    if (r.length && (!range || /^bytes=0-/.test(range))) await audit(db, user, "audio.play", turnId, { clip: seq });
    return r;
  });
  if (!a) throw new HttpError(404, "No recording for that answer.");
  const res = await get(a.path, { access: "private" });
  if (!res) throw new HttpError(404, "Recording not found.");
  return new Response(res.stream, { headers: { "Content-Type": res.headers.get("content-type") ?? "audio/webm", "Cache-Control": "private, no-store" } });
});
