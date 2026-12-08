import { sql } from "@/lib/db";
import { claude, MODELS, textOf } from "@/lib/claude";
import { INTERVIEWER } from "@/lib/prompts";
import { handle } from "@/lib/api";

export const POST = handle(async (req) => {
  const b = await req.json();
  if (!b.consent || !b.name?.trim()) return Response.json({ error: "Name and recorded consent are required." }, { status: 400 });
  const years = Number.parseInt(b.years, 10);
  // Ask Claude first so a failed call doesn't leave an orphan session.
  const r = await claude.messages.create({
    model: MODELS.interview, max_tokens: 200,
    system: [{ type: "text", text: INTERVIEWER, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Start the interview. Name: ${b.name}. Role: ${b.role || "not given"}. Years: ${Number.isFinite(years) ? years : "not given"}. Focus: ${b.topic || "general"}. Open warmly with one easy question about what they work on.` }],
  });
  const [emp] = await sql`insert into employees (name, role, department, years_of_service, consent_at) values (${b.name.trim()}, ${b.role || null}, ${b.department || null}, ${Number.isFinite(years) ? years : null}, now()) returning id`;
  const [s] = await sql`insert into sessions (employee_id, topic) values (${emp.id}, ${b.topic || null}) returning id`;
  await sql`insert into turns (session_id, speaker, text) values (${s.id}, 'interviewer', ${textOf(r)})`;
  return Response.json({ id: s.id });
});
