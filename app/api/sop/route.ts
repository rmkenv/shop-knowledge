import { sql } from "@/lib/db";
import { claude, MODELS, textOf } from "@/lib/claude";
import { SOP_WRITER } from "@/lib/prompts";
import { handle, isUuid } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
export const maxDuration = 300;

export const POST = handle(async (req) => {
  await requireUser(STAFF);
  const { sessionId } = await req.json();
  if (!isUuid(sessionId)) return Response.json({ error: "Unknown session." }, { status: 404 });
  const facts = await sql`select id, type, task, asset_tag, content from facts where session_id = ${sessionId} order by id`;
  const byTask = new Map<string, any[]>();
  // Group case-insensitively so "Pump reset" and "pump reset" become one SOP.
  facts.forEach((f) => { const k = f.task.trim().toLowerCase(); byTask.set(k, [...(byTask.get(k) ?? []), f]); });
  const results = await Promise.allSettled([...byTask.values()].map(async (fs) => {
    const task = fs[0].task.trim();
    const r = await claude.messages.create({
      model: MODELS.interview, max_tokens: 2000, system: SOP_WRITER,
      messages: [{ role: "user", content: `Task: ${task}\n<facts>\n${fs.map((f) => `- [${f.type}]${f.asset_tag ? ` (asset: ${f.asset_tag})` : ""} ${f.content}`).join("\n")}\n</facts>` }],
    });
    const ids = fs.map((f) => Number(f.id));
    // Never overwrite a procedure a supervisor has approved or edited; only refresh untouched drafts.
    const out = await sql`insert into sops (session_id, task, markdown, source_fact_ids) values (${sessionId}, ${task}, ${textOf(r)}, ${ids})
      on conflict (session_id, task) do update set markdown = excluded.markdown, source_fact_ids = excluded.source_fact_ids, version = sops.version + 1, status = 'draft'
      where sops.status <> 'approved' and sops.edited_by is null returning id`;
    return out.length;
  }));
  const failed = results.filter((r) => r.status === "rejected").length;
  const kept = results.filter((r) => r.status === "fulfilled" && r.value === 0).length;
  await sql`update sessions set status = 'complete', ended_at = now() where id = ${sessionId}`;
  return Response.json({ written: results.length - failed - kept, kept, failed });
});
