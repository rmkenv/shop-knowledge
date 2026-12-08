# Shop Knowledge

Interviews retiring public works and trades staff, extracts structured facts, drafts SOPs, and answers questions about the report with cited quotes.

## Setup
1. Push to GitHub, import the repo in Vercel.
2. Add Neon Postgres from the Vercel Marketplace (sets `DATABASE_URL`).
   - New database: run `db/schema.sql` in the Neon SQL editor.
   - Existing database from the first version: run `db/migrations/002_auth_review_audio.sql` instead.
3. Add environment variables in Vercel: `ANTHROPIC_API_KEY` and `AUTH_SECRET` (any random string of 16+ characters; keep it private).
4. Optional, for saving interview audio: Storage tab, add Vercel Blob as a **private** store. It sets `BLOB_READ_WRITE_TOKEN`. Without it everything works except audio.
5. Redeploy, open the site, and you'll land on `/setup`. Create the first supervisor with the `AUTH_SECRET` value as the setup code. Add everyone else from the Team page.

## Roles
- **Interviewer:** starts and runs interviews, writes draft procedures.
- **Supervisor:** everything an interviewer can do, plus approve, edit and reject procedures, hear the original audio behind each one, and manage the team.
- **Crew:** sees only approved procedures and can ask questions about them. Never sees transcripts or drafts.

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
- Sign-in has no lockout or rate limiting yet. Use long passwords, and keep Vercel Deployment Protection on while piloting.
- Audio clips over about 4 MB (roughly 2 to 3 minutes of speech) skip audio saving; the transcript is still saved.

## Not built yet
- Per-fact review (approve or reject individual extracted facts)
- CSV export of facts by asset tag for your CMMS
- Printable one-page procedures with QR codes
- Uploading existing manuals or asset lists before an interview
- Password reset (a supervisor can remove and re-add someone)
