import { sql } from "@/lib/db";
import { claude, MODELS, textOf } from "@/lib/claude";
import { INTERVIEWER } from "@/lib/prompts";
import { handle, HttpError, isUuid } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
import { gapsFrom } from "@/lib/gaps";

export const POST = handle(async (req) => {
  const user = await requireUser(STAFF);
  const b = await req.json();
  if (!b.consent) throw new HttpError(400, "Confirm the employee agreed to be recorded.");
  let emp: any = null;
  if (b.employeeId) {
    if (!isUuid(b.employeeId)) throw new HttpError(404, "Unknown employee.");
    [emp] = await sql`select id, name, role, years_of_service years from employees where id = ${b.employeeId}`;
    if (!emp) throw new HttpError(404, "Unknown employee.");
  } else if (!b.name?.trim()) throw new HttpError(400, "Name and recorded consent are required.");

  const years = emp ? emp.years : Number.parseInt(b.years, 10);
  const name = emp ? emp.name : b.name.trim();
  const role = emp ? emp.role : b.role;
  const gaps = emp ? gapsFrom((await sql`select p.markdown from sops p join sessions s on s.id = p.session_id where s.employee_id = ${emp.id} and p.status <> 'rejected'`).map((r) => r.markdown)) : [];
  const carry = gaps.map((g) => `- ${g}`).join("\n");

  // Ask Claude first so a failed call doesn't leave an orphan session.
  const r = await claude.messages.create({
    model: MODELS.interview, max_tokens: 200,
    system: [{ type: "text", text: INTERVIEWER, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: emp && carry
      ? `Start a follow-up session. Name: ${name}. Role: ${role || "not given"}. Focus: ${b.topic || "general"}.\n<open_gaps>\n${carry}\n</open_gaps>\nThank them for coming back, then ask about the first open gap in one question.`
      : `Start the interview. Name: ${name}. Role: ${role || "not given"}. Years: ${Number.isFinite(years) ? years : "not given"}. Focus: ${b.topic || "general"}. Open warmly with one easy question about what they work on.` }],
  });
  if (!emp) {
    [emp] = await sql`insert into employees (name, role, department, years_of_service, consent_at) values (${name}, ${b.role || null}, ${b.department || null}, ${Number.isFinite(years) ? years : null}, now()) returning id`;
  }
  const [s] = await sql`insert into sessions (employee_id, topic, created_by, carry_over) values (${emp.id}, ${b.topic || null}, ${user.id}, ${carry || null}) returning id`;
  await sql`insert into turns (session_id, speaker, text) values (${s.id}, 'interviewer', ${textOf(r)})`;
  return Response.json({ id: s.id });
});
