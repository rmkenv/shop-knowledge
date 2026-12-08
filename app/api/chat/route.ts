import { withOrg } from "@/lib/db";
import { claude, MODELS } from "@/lib/claude";
import { CHAT } from "@/lib/prompts";
import { handle, isUuid } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { assertUnderCap, logUsage } from "@/lib/usage";
export const maxDuration = 60;

export const POST = handle(async (req) => {
  const user = await requireUser();
  const crew = user.role === "crew";
  const { sessionId, messages } = await req.json();
  if (!isUuid(sessionId) || !Array.isArray(messages) || !messages.length) return Response.json({ error: "Missing session or question." }, { status: 400 });
  // Crew only ever see approved procedures, never the raw transcript or unreviewed drafts.
  const { sops, turns } = await withOrg(user.orgId, async (db) => ({
    sops: crew
      ? await db`select task, markdown from sops where session_id = ${sessionId} and status = 'approved' order by task`
      : await db`select task, markdown from sops where session_id = ${sessionId} and status <> 'rejected' order by task`,
    turns: crew ? [] : await db`select speaker, text from turns where session_id = ${sessionId} order by id`,
  }));
  if (!crew && !turns.length) return Response.json({ error: "Unknown session." }, { status: 404 });
  if (crew && !sops.length) return Response.json({ error: "No approved procedures here yet." }, { status: 404 });
  await assertUnderCap(user.orgId);
  const doc = (title: string, data: string) => ({ type: "document" as const, title, citations: { enabled: true },
    source: { type: "text" as const, media_type: "text/plain" as const, data } });
  const docs: any[] = [
    ...(crew ? [] : [doc("Interview transcript", turns.map((t) => `${t.speaker}: ${t.text}`).join("\n"))]),
    ...sops.map((s) => doc(`${crew ? "Approved procedure" : "SOP draft"}: ${s.task}`, s.markdown)),
  ];
  docs[docs.length - 1].cache_control = { type: "ephemeral" };
  // Only role + text content from the client; documents always ride on the first user message.
  const clean = messages.slice(-20).map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content ?? "") }));
  if (clean[0].role !== "user") clean.shift();
  const msgs = clean.map((m: any, i: number) => (i === 0 ? { role: "user", content: [...docs, { type: "text", text: m.content }] } : m));
  const r = await claude.messages.create({ model: MODELS.interview, max_tokens: 1000, system: CHAT, messages: msgs });
  await withOrg(user.orgId, (db) => logUsage(db, "chat", MODELS.interview, r));
  const text = r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const seen = new Set<string>();
  const sources = r.content.flatMap((b: any) => b.citations ?? [])
    .map((c: any) => ({ doc: c.document_title ?? "Source", quote: String(c.cited_text ?? "").trim() }))
    .filter((s: any) => s.quote && !seen.has(s.doc + s.quote) && seen.add(s.doc + s.quote));
  return Response.json({ text, sources });
});
