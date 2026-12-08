import { withOrg } from "@/lib/db";
import { handle, HttpError, isUuid } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
export const maxDuration = 60;
const MAX = 4 * 1024 * 1024;

// Speech-to-text through any OpenAI-compatible /audio/transcriptions endpoint (OpenAI, Groq, a self-hosted Whisper, ...).
// Nothing is stored here; the browser keeps the clip and uploads it with the answer.
export const POST = handle(async (req) => {
  const user = await requireUser(STAFF);
  const key = process.env.TRANSCRIBE_API_KEY;
  if (!key) throw new HttpError(501, "Server transcription isn't set up.");
  const sessionId = new URL(req.url).searchParams.get("sessionId");
  if (!isUuid(sessionId)) throw new HttpError(400, "Missing session.");
  const body = await req.arrayBuffer();
  if (!body.byteLength) throw new HttpError(400, "Empty recording.");
  if (body.byteLength > MAX) throw new HttpError(413, "That recording is too long. Record shorter answers.");
  const type = (req.headers.get("content-type") ?? "audio/webm").split(";")[0];
  if (!type.startsWith("audio/")) throw new HttpError(400, "Not an audio file.");
  // Registered asset names and tags go in as a vocabulary hint, which helps with "AHU-3" and brand names.
  const vocab = await withOrg(user.orgId, async (db) => {
    const [s] = await db`select id from sessions where id = ${sessionId}`;
    if (!s) return null;
    return (await db`select tag, name from assets order by created_at desc limit 80`).map((a) => [a.tag, a.name].filter(Boolean).join(" ")).join(", ").slice(0, 800);
  });
  if (vocab === null) throw new HttpError(404, "Unknown session.");
  const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "webm";
  const fd = new FormData();
  fd.append("file", new Blob([body], { type }), `clip.${ext}`);
  fd.append("model", process.env.TRANSCRIBE_MODEL || "whisper-1");
  fd.append("response_format", "json");
  fd.append("language", process.env.TRANSCRIBE_LANGUAGE || "en");
  if (vocab) fd.append("prompt", `Maintenance and public works interview. Equipment: ${vocab}`);
  const base = (process.env.TRANSCRIBE_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  let res: Response;
  try { res = await fetch(`${base}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(50_000) }); }
  catch { throw new HttpError(502, "The transcription service didn't respond. Type the answer, or try again."); }
  if (!res.ok) throw new HttpError(502, "The transcription service refused that clip. Type the answer, or try again.");
  const out = await res.json().catch(() => ({}));
  return Response.json({ text: String(out.text ?? "").trim() });
});
