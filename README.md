# Shop Knowledge

Interviews retiring public works and trades staff, extracts structured facts, drafts SOPs, and answers questions about the report with cited quotes.

## Setup
1. Push to GitHub, import the repo in Vercel.
2. Add Neon Postgres from the Vercel Marketplace (sets `DATABASE_URL`), then run `db/schema.sql` in the Neon SQL editor.
3. Add `ANTHROPIC_API_KEY` in Vercel env vars. Model IDs can be overridden with `INTERVIEW_MODEL` / `EXTRACT_MODEL`.
4. `npm install && npm run dev` locally with a `.env.local` copied from `.env.example`.

## How it works
- `/` start a session (consent required) → `/interview/[id]` voice or text interview → `/report/[id]` SOP drafts + chat.
- Interviewer: Sonnet, system prompt cached. Extractor: Haiku with a forced `save_facts` tool call, so every answer returns schema-shaped facts.
- SOP writer: one call per task, marks gaps as `[ask employee: ...]`.
- Chat: transcript and SOPs passed as documents with citations enabled; sources show the employee's actual words.
- Voice uses the browser Web Speech API (Chrome, Edge, Safari). Questions are read aloud.

## Notes from testing
- Every route was tested end to end against Postgres 16 and a mock Claude API: session start, interview turns, fact extraction, SOP generation and re-versioning, cited chat, bad IDs, and a Claude outage.
- If a Claude call fails mid-interview, nothing is written and the answer stays in the box to resend.
- Prompt caching only kicks in above a minimum prompt length (around 1,024 tokens for Sonnet). The interviewer prompt is shorter than that today, so it won't cache until the question bank grows. The chat documents are large enough to cache.
- `api/sop` sets `maxDuration = 300`, which needs Vercel's Fluid compute (on by default for new projects). Without it, lower it to 60.
- Browsers block speech until the person taps something, so the first question isn't read aloud until they tap "Repeat question" or the mic.

## Not built yet
- Auth (add before real data; e.g. Clerk or Vercel password protection)
- Audio storage in Vercel Blob (`sessions.audio_url` is ready)
- Fact review and SOP approval screens (`review_status`, `status`, `approver` columns are ready)
- CSV export of facts by asset tag for your CMMS
- Resuming a session list / multiple sessions per employee in the UI
