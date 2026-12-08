import { withOrg } from "@/lib/db";
import { claude, MODELS, textOf } from "@/lib/claude";
import { SOP_WRITER } from "@/lib/prompts";
import { handle, isUuid } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
import { assertUnderCap, logUsage } from "@/lib/usage";
import { recordVersion } from "@/lib/audit";
export const maxDuration = 300;

export const POST = handle(async (req) => {
  const user = await requireUser(STAFF);
  const { sessionId } = await req.json();
  if (!isUuid(sessionId)) return Response.json({ error: "Unknown session." }, { status: 404 });
  const facts = await withOrg(user.orgId, async (db) => {
    const [s] = await db`select id from sessions where id = ${sessionId}`;
    if (!s) return null;
    return await db`select id, type, task, asset_tag, content from facts where session_id = ${sessionId} order by id`;
  });
  if (!facts) return Response.json({ error: "Unknown session." }, { status: 404 });

  await assertUnderCap(user.orgId);
  const byTask = new Map<string, any[]>();
  // Group case-insensitively so "Pump reset" and "pump reset" become one SOP.
  facts.forEach((f) => { const k = f.task.trim().toLowerCase(); byTask.set(k, [...(byTask.get(k) ?? []), f]); });
  const drafts = await Promise.allSettled([...byTask.values()].map(async (fs) => {
    const task = fs[0].task.trim();
    const r = await claude.messages.create({
      model: MODELS.interview, max_tokens: 2000, system: SOP_WRITER,
      messages: [{ role: "user", content: `Task: ${task}\n<facts>\n${fs.map((f) => `- [${f.type}]${f.asset_tag ? ` (asset: ${f.asset_tag})` : ""} ${f.content}`).join("\n")}\n</facts>` }],
    });
    return { task, markdown: textOf(r), ids: fs.map((f) => Number(f.id)), r };
  }));
  const done = drafts.flatMap((d) => (d.status === "fulfilled" ? [d.value] : []));
  const failed = drafts.length - done.length;

  const written = await withOrg(user.orgId, async (db) => {
    let w = 0;
    for (const d of done) {
      // Never overwrite a procedure a supervisor has approved or edited; only refresh untouched drafts.
      const out = await db`insert into sops (session_id, task, markdown, source_fact_ids) values (${sessionId}, ${d.task}, ${d.markdown}, ${d.ids})
        on conflict (session_id, task) do update set markdown = excluded.markdown, source_fact_ids = excluded.source_fact_ids, version = sops.version + 1, status = 'draft'
        where sops.status <> 'approved' and sops.edited_by is null returning id`;
      w += out.length;
      if (out.length) await recordVersion(db, Number(out[0].id), "generated", user.name);
      await logUsage(db, "sop", MODELS.interview, d.r);
    }
    await db`update sessions set status = 'complete', ended_at = now() where id = ${sessionId}`;
    return w;
  });
  return Response.json({ written, kept: done.length - written, failed });
});
