import { put, get } from "@vercel/blob";
import { withOrg } from "@/lib/db";
import { handle, HttpError, isUuid } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
export const maxDuration = 60;
const MAX = 4 * 1024 * 1024; // Vercel functions accept bodies up to about 4.5 MB

// Save one answer's audio. Stored as a private blob and only played back through GET below.
export const POST = handle(async (req) => {
  const user = await requireUser(STAFF);
  const url = new URL(req.url);
  const sessionId = url.searchParams.get("sessionId"); const turnId = Number(url.searchParams.get("turnId"));
  if (!isUuid(sessionId) || !Number.isInteger(turnId)) throw new HttpError(400, "Missing session or turn.");
  const [t] = await withOrg(user.orgId, (db) => db`select id from turns where id = ${turnId} and session_id = ${sessionId} and speaker = 'employee'`);
  if (!t) throw new HttpError(404, "Unknown turn.");
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new HttpError(501, "Audio storage isn't set up.");
  const body = await req.arrayBuffer();
  if (!body.byteLength) throw new HttpError(400, "Empty recording.");
  if (body.byteLength > MAX) throw new HttpError(413, "Recording is too long to save.");
  const type = (req.headers.get("content-type") ?? "audio/webm").split(";")[0];
  if (!type.startsWith("audio/")) throw new HttpError(400, "Not an audio file.");
  const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
  const blob = await put(`orgs/${user.orgId}/sessions/${sessionId}/turn-${turnId}.${ext}`, Buffer.from(body), { access: "private", contentType: type, addRandomSuffix: true });
  await withOrg(user.orgId, (db) => db`update turns set audio_path = ${blob.pathname} where id = ${turnId}`);
  return Response.json({ ok: true });
});

export const GET = handle(async (req) => {
  const user = await requireUser(STAFF);
  const turnId = Number(new URL(req.url).searchParams.get("turnId"));
  if (!Number.isInteger(turnId)) throw new HttpError(400, "Missing turn.");
  const [t] = await withOrg(user.orgId, (db) => db`select audio_path from turns where id = ${turnId}`);
  if (!t?.audio_path) throw new HttpError(404, "No recording for that answer.");
  const res = await get(t.audio_path, { access: "private" });
  if (!res) throw new HttpError(404, "Recording not found.");
  return new Response(res.stream, { headers: { "Content-Type": res.headers.get("content-type") ?? "audio/webm", "Cache-Control": "private, no-store" } });
});
