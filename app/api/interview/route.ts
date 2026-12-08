import { withOrg } from "@/lib/db";
import { claude, MODELS, textOf } from "@/lib/claude";
import { INTERVIEWER, EXTRACTOR, FACT_TOOL } from "@/lib/prompts";
import { handle, isUuid } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
import { assertUnderCap, logUsage } from "@/lib/usage";
import { loadRegistry, linkFacts } from "@/lib/registry";
export const maxDuration = 60;
const TYPES = new Set(["step", "warning", "tool", "frequency", "location", "contact", "failure_sign"]);

export const GET = handle(async (req) => {
  const user = await requireUser(STAFF);
  const id = new URL(req.url).searchParams.get("sessionId");
  if (!isUuid(id)) return Response.json({ error: "Unknown session." }, { status: 404 });
  const out = await withOrg(user.orgId, async (db) => {
    const [s] = await db`select e.name, e.role, s.topic, s.status from sessions s join employees e on e.id = s.employee_id where s.id = ${id}`;
    if (!s) return null;
    return { session: s, turns: await db`select speaker, text from turns where session_id = ${id} order by id` };
  });
  if (!out) return Response.json({ error: "Unknown session." }, { status: 404 });
  return Response.json({ ...out, features: { transcribe: !!process.env.TRANSCRIBE_API_KEY } });
});

export const POST = handle(async (req) => {
  const user = await requireUser(STAFF);
  const { sessionId, answer, edited } = await req.json();
  if (!isUuid(sessionId) || !answer?.trim()) return Response.json({ error: "Missing session or answer." }, { status: 400 });

  const ctx = await withOrg(user.orgId, async (db) => {
    const [s] = await db`select e.name, e.role, s.topic, s.carry_over from sessions s join employees e on e.id = s.employee_id where s.id = ${sessionId}`;
    if (!s) return null;
    const [lastQ] = await db`select text from turns where session_id = ${sessionId} and speaker = 'interviewer' order by id desc limit 1`;
    const recent = (await db`select speaker, text from turns where session_id = ${sessionId} order by id desc limit 11`).reverse();
    const known = await db`select type, task, content from facts where session_id = ${sessionId} order by id`;
    const registry = await loadRegistry(db);
    return { s, lastQ, recent, known, registry };
  });
  if (!ctx) return Response.json({ error: "Unknown session." }, { status: 404 });
  const { s, lastQ, recent, known, registry } = ctx;
  // Canonical tags help the extractor write the same name every time. Capped so the prompt stays small.
  const tagList = registry.slice(0, 400).map((a) => `${a.tag}${a.name ? ` (${a.name})` : ""}`).join("\n");

  await assertUnderCap(user.orgId);
  // Both model calls finish before anything is written, so a failure never leaves a half-saved turn.
  const [ex, next] = await Promise.all([
    claude.messages.create({
      model: MODELS.extract, max_tokens: 1500, system: EXTRACTOR,
      tools: [FACT_TOOL], tool_choice: { type: "tool", name: "save_facts" },
      messages: [{ role: "user", content: `${tagList ? `<registered_assets>\n${tagList}\n</registered_assets>\nFor asset_tag, use the exact registered tag when the answer clearly refers to one of these; otherwise write what the employee said.\n` : ""}<question>${lastQ?.text ?? ""}</question>\n<answer>${answer}</answer>` }],
    }),
    claude.messages.create({
      model: MODELS.interview, max_tokens: 200,
      system: [{ type: "text", text: INTERVIEWER, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content:
        `<employee>${s.name}, ${s.role ?? "role not given"}. Session focus: ${s.topic ?? "general"}</employee>\n` +
        `${s.carry_over ? `<open_gaps>\n${s.carry_over}\n</open_gaps>\n` : ""}<facts>\n${known.map((k) => `- [${k.type}] ${k.task}: ${k.content}`).join("\n")}\n</facts>\n` +
        `<recent_turns>\n${[...recent, { speaker: "employee", text: answer }].map((t) => `${t.speaker}: ${t.text}`).join("\n")}\n</recent_turns>\nAsk the next question.` }],
    }),
  ]);
  const call = ex.content.find((c) => c.type === "tool_use");
  const facts = (((call?.input as any)?.facts ?? []) as any[]).filter((f) => f?.content && f?.task && TYPES.has(f.type));
  const question = textOf(next) || "Is there anything else about that you'd want the next person to know?";

  const turnId = await withOrg(user.orgId, async (db) => {
    const [turn] = await db`insert into turns (session_id, speaker, text, edited) values (${sessionId}, 'employee', ${answer}, ${!!edited}) returning id`;
    const ids: number[] = [];
    for (const f of facts) {
      const conf = Math.min(1, Math.max(0, Number(f.confidence) || 0));
      const [r] = await db`insert into facts (session_id, turn_id, type, task, asset_tag, content, confidence) values (${sessionId}, ${turn.id}, ${f.type}, ${f.task.trim()}, ${f.asset_tag?.trim() || null}, ${f.content}, ${conf}) returning id`;
      ids.push(Number(r.id));
    }
    await linkFacts(db, registry, ids);
    await db`insert into turns (session_id, speaker, text) values (${sessionId}, 'interviewer', ${question})`;
    await logUsage(db, "extract", MODELS.extract, ex);
    await logUsage(db, "interview", MODELS.interview, next);
    return Number(turn.id);
  });
  return Response.json({ question, factsAdded: facts.length, turnId });
});
