# Isolation tests

Proves one organization can't read or change another's data. Run it after changing any route.

1. Make a **throwaway** Postgres database and load `db/schema.sql` into it (never point this at real data).
2. Start the app against it with fake Claude responses:
   ```
   node tests/mock-claude.js &            # fake Claude API on :4010 (set MOCKLOG=/tmp/mock-log.json first)
   DATABASE_URL=<throwaway url> AUTH_SECRET=0123456789abcdef0123 ROOT_DOMAIN=example.com \
   ANTHROPIC_API_KEY=test ANTHROPIC_BASE_URL=http://localhost:4010 npm run build && npm start -- -p 3100
   ```
3. Start the app with `TRANSCRIBE_API_KEY=test-key TRANSCRIBE_BASE_URL=http://localhost:4010` as well (the mock also answers transcription), and `export MOCKLOG=/tmp/mock-log.json` for both processes.
4. Run `TEST_DATABASE_URL=<throwaway url> tests/isolation.sh` and then `tests/v2.sh` (registry, history, audit log, transcription, two-step sign-in). `npm run test:unit` checks the code generator, encryption, CSV parsing and asset matching without a database.

`npm run check:tenancy` is a quick static check that nothing bypasses `withOrg`.
