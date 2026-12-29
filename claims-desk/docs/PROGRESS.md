# Claims Desk: progress

Ticked = built, tests pass. Details of each step are in [BUILD_PLAN.md](BUILD_PLAN.md).

## Part A: done

- [x] **Step 1:** Project, Docker database, tables, sample payers
- [x] **Step 2:** Create and list claims
- [x] **Step 3:** Fake policy search and checks, plus a professional redesign of the screens
- [x] **Step 4:** Paper upload and private storage
- [x] **Step 5:** Fake AI reading, correction and confirmation
- [x] **Step 6:** PA form, draft, approval and fake sending
- [x] **Step 7:** Real AI reading and writing with Gemini (papers and PA email); sample papers read at 94% (`npm run accuracy`)
- [x] **Step 8:** Full journey test (Playwright, desktop and 360 px phone) and README

## Set-up done

- [x] `develop` branch created
- [x] Claude dev-workflow (skills, agents, push gate) added to `.claude/`
- [x] Gemini API key saved in `.env` and checked

## Part B (later, only when asked)

- [ ] Insurer replies: approved, question or denied
- [ ] Answer questions, ask for a higher amount
- [ ] Final bill, discharge summary, final claim
- [ ] Payments and missing money
- [ ] Before real patients: login and roles, separate data per hospital, encryption, backups, privacy advice, security test
- [ ] Hospital mailbox, then the Eka Care sandbox
