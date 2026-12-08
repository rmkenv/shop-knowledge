# Shop Knowledge

Interviews retiring public works and trades staff, extracts structured facts, drafts SOPs, and answers questions about the report with cited quotes.

## Setup
1. Push to GitHub, import the repo in Vercel.
2. Add Neon Postgres from the Vercel Marketplace (sets `DATABASE_URL`).
   - New database: run `db/schema.sql` in the Neon SQL editor.
   - Existing database: run the migrations you haven't yet, in order: `002_auth_review_audio.sql`, `003_multi_tenant.sql`, then `004_usage_and_lockout.sql`. Run them as the same database user the app connects with (the Neon SQL editor does). All existing data moves into an organization with the slug `default`, so nothing changes for current users.
3. Add environment variables in Vercel: `ANTHROPIC_API_KEY` and `AUTH_SECRET` (any random string of 16+ characters; keep it private).
4. Optional, for saving interview audio: Storage tab, add Vercel Blob as a **private** store. It sets `BLOB_READ_WRITE_TOKEN`. Without it everything works except audio.
5. Redeploy, open the site, and you'll land on `/setup`. Create the first supervisor with the `AUTH_SECRET` value as the setup code. Add everyone else from the Team page.

## Roles
- **Interviewer:** starts and runs interviews, writes draft procedures.
- **Supervisor:** everything an interviewer can do, plus approve, edit and reject procedures, hear the original audio behind each one, and manage the team.
- **Crew:** sees only approved procedures and can ask questions about them. Never sees transcripts or drafts.

## Multiple organizations
One deployment serves many customers. Each organization's people, interviews, procedures and audio are separate, and Postgres itself enforces that, not just the app.

- **Addresses.** Customers live at `<slug>.<ROOT_DOMAIN>`, for example `springfield.yourapp.com`. Set `ROOT_DOMAIN` in Vercel, and add `yourapp.com` and `*.yourapp.com` under the project's Domains (a wildcard needs the domain on Vercel's nameservers). Any other address, including the plain `*.vercel.app` URL, opens the org named by `DEFAULT_ORG_SLUG` (default `default`), so a single-customer install needs no DNS at all.
- **Create a customer.** From any machine with `DATABASE_URL` set:
  `ROOT_DOMAIN=yourapp.com npm run create-org -- springfield "Springfield DPW" "Pat Smith" "a-temporary-password"`
  The supervisor signs in at that address and is prompted to change the temporary password. Customers never see `AUTH_SECRET`.
- **Rename the original org.** `update orgs set slug = 'springfield', name = 'Springfield DPW' where slug = 'default';` then set `DEFAULT_ORG_SLUG=springfield`.
- **Suspend a customer.** `update orgs set status = 'suspended' where slug = '...';` Their sign-ins stop working immediately.
- **How isolation works.** Every tenant table has an `org_id`. Each request runs in one transaction as a restricted database role (`kc_app`) with the org set, and row-level security hides and refuses every other org's rows, whatever the query says. The same name can exist in two orgs as two different people. A sign-in cookie only works on its own org's address.
- **Guard rails.** `npm run check:tenancy` fails if any code reaches tenant data without going through `withOrg`. `tests/isolation.sh` attacks one org with another's IDs and cookies across every route; run it after changing any route (see `tests/README.md`).

## Assets and printing
- **Assets page** (interviewers and supervisors): everything employees said about specific equipment, grouped by asset name across all interviews, with who said it and whether it ended up in an approved procedure. Names that differ only by capitalization or spacing are grouped together; spelling variants are not merged yet.
- **CSV export** on that page, for your maintenance system or a spreadsheet. It opens cleanly in Excel, and cells that start with `=`, `+`, `-` or `@` are neutralized so interview text can never run as a formula.
- **Print version** of any procedure (link on each procedure): a clean one-page handout with the approver, date and version, which also works well on a phone. Unapproved drafts print with a "not approved for use" banner, and crew can only open approved ones.

## Usage and limits
- Every AI call is logged by organization. Each org has a monthly token limit (input plus output), default 3,000,000, set with `DEFAULT_MONTHLY_TOKEN_CAP`. At the limit, new interviews, answers, procedure drafts and chat questions stop with a plain message until the next month or until you raise it:
  `update orgs set settings = settings || '{"monthly_token_cap": 10000000}' where slug = 'springfield';`
- See where usage stands: `DATABASE_URL=... npm run usage`.
- Sign-in locks for 15 minutes after 8 failed attempts on one name from one address, or 30 from one address overall.

## How review works
- Drafts are never visible to crew until a supervisor approves them.
- Editing sends a procedure back to draft. A procedure with `[ask employee: ...]` gaps can't be approved until they're resolved.
- Regenerating procedures never overwrites one that's approved or edited.
- Open `[ask employee]` questions carry into the next interview with that employee, and stay open until a supervisor resolves them in review.

## Local development
`npm install && npm run dev` with a `.env.local` copied from `.env.example`.

## Notes from testing
- Every route was tested end to end against Postgres 16 and a mock Claude API: session start, interview turns, fact extraction, SOP generation and re-versioning, cited chat, bad IDs, and a Claude outage.
- If a Claude call fails mid-interview, nothing is written and the answer stays in the box to resend.
- Prompt caching only kicks in above a minimum prompt length (around 1,024 tokens for Sonnet). The interviewer prompt is shorter than that today, so it won't cache until the question bank grows. The chat documents are large enough to cache.
- `api/sop` sets `maxDuration = 300`, which needs Vercel's Fluid compute (on by default for new projects). Without it, lower it to 60.
- Browsers block speech until the person taps something, so the first question isn't read aloud until they tap "Repeat question" or the mic.

- Sign-in, roles, review, audio and carry-over were tested end to end against Postgres 16 and a mock Claude API, including the migration path from the first version. Saving audio to a real Blob store was **not** tested, because it needs a live token. Check it once after setup.
- Multi-tenancy was tested against Postgres 16 on both migration paths (existing data and fresh), directly in SQL (no org set shows nothing; cross-org updates touch nothing; writing another org's ID is refused) and over HTTP across two orgs that each have a "Pat". Neon's own role setup was not available to test, so confirm once after migrating that the Team page and an interview work.
- Sign-in lockout is per address, so it slows guessing but a determined attacker with many addresses is only slowed, not stopped. Use long passwords, and keep Vercel Deployment Protection on while piloting.
- Audio clips over about 4 MB (roughly 2 to 3 minutes of speech) skip audio saving; the transcript is still saved.

## Not built yet
- Platform admin console (orgs are created and suspended with the script and SQL above for now)
- Per-organization prompts and settings (coverage areas, SOP template, terminology, retention)
- Automatic retention and an offboarding export
- Per-fact review (approve or reject individual extracted facts)
- QR codes on equipment that open a procedure
- Merging asset names that are spelled differently, or matching them to your asset IDs
- Uploading existing manuals or asset lists before an interview
- Password reset (a supervisor can remove and re-add someone)
