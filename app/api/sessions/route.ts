import { withOrg } from "@/lib/db";
import { claude, MODELS, textOf } from "@/lib/claude";
import { INTERVIEWER } from "@/lib/prompts";
import { handle, HttpError, isUuid } from "@/lib/api";
import { requireUser, STAFF } from "@/lib/auth";
import { gapsFrom } from "@/lib/gaps";
import { assertUnderCap, logUsage } from "@/lib/usage";
import { audit } from "@/lib/audit";

export const POST = handle(async (req) => {
  const user = await requireUser(STAFF);
  const b = await req.json();
  if (!b.consent) throw new HttpError(400, "Confirm the employee agreed to be recorded.");
  let emp: any = null; let gaps: string[] = [];
  if (b.employeeId) {
    if (!isUuid(b.employeeId)) throw new HttpError(404, "Unknown employee.");
    ({ emp, gaps } = await withOrg(user.orgId, async (db) => {
      const [e] = await db`select id, name, role, years_of_service years from employees where id = ${b.employeeId}`;
      if (!e) return { emp: null, gaps: [] };
      const md = await db`select p.markdown from sops p join sessions s on s.id = p.session_id where s.employee_id = ${e.id} and p.status <> 'rejected'`;
      return { emp: e, gaps: gapsFrom(md.map((r) => r.markdown)) };
    }));
    if (!emp) throw new HttpError(404, "Unknown employee.");
  } else if (!b.name?.trim()) throw new HttpError(400, "Name and recorded consent are required.");

  const years = emp ? emp.years : Number.parseInt(b.years, 10);
  const name = emp ? emp.name : b.name.trim();
  const role = emp ? emp.role : b.role;
  const carry = gaps.map((g) => `- ${g}`).join("\n");

  await assertUnderCap(user.orgId);
  // Ask Claude first (outside any transaction) so a failed call doesn't leave an orphan session.
  const r = await claude.messages.create({
    model: MODELS.interview, max_tokens: 200,
    system: [{ type: "text", text: INTERVIEWER, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: emp && carry
      ? `Start a follow-up session. Name: ${name}. Role: ${role || "not given"}. Focus: ${b.topic || "general"}.\n<open_gaps>\n${carry}\n</open_gaps>\nThank them for coming back, then ask about the first open gap in one question.`
      : `Start the interview. Name: ${name}. Role: ${role || "not given"}. Years: ${Number.isFinite(years) ? years : "not given"}. Focus: ${b.topic || "general"}. Open warmly with one easy question about what they work on.` }],
  });
  const id = await withOrg(user.orgId, async (db) => {
    let empId = emp?.id;
    if (!empId) [{ id: empId }] = await db`insert into employees (name, role, department, years_of_service, consent_at) values (${name}, ${b.role || null}, ${b.department || null}, ${Number.isFinite(years) ? years : null}, now()) returning id`;
    const [s] = await db`insert into sessions (employee_id, topic, created_by, carry_over) values (${empId}, ${b.topic || null}, ${user.id}, ${carry || null}) returning id`;
    await db`insert into turns (session_id, speaker, text) values (${s.id}, 'interviewer', ${textOf(r)})`;
    await logUsage(db, "interview", MODELS.interview, r);
    await audit(db, user, "session.start", s.id, { employee: name });
    return s.id;
  });
  return Response.json({ id });
});
