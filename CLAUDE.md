# Hospital AI Automation

The app lives in `claims-desk/`. Follow `claims-desk/docs/BUILD_PLAN.md`: build Part A one step at a time, run the tests after each step, explain in simple English, then wait for "next".

- Start everything: `cd claims-desk && npm run dev` (Postgres on 127.0.0.1:5434, API on 127.0.0.1:4000, screens on 127.0.0.1:5180)
- Tests: `cd claims-desk && npm test` (uses the separate `claims_test` database)
- Pinned on purpose: Prisma 6 (not 7+), TypeScript 5.9.

- Progress: tick each finished step in `claims-desk/docs/PROGRESS.md`.
