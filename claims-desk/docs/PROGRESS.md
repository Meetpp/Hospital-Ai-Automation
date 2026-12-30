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

## Part B (in progress)

- [x] **B1:** Insurer replies: upload or paste the reply; AI reads approved, question or denied, with the approved amount. Staff check and confirm; only then does the claim move to Approved, Insurer query or Denied. Fixed rules check it is the right patient and that the amount, questions or reason are filled in. A denied claim can be closed. *(2026-12-30; tests: `server/test/b1.test.ts`, browser journey extended)*
- [x] **B2:** Answer an insurer's question, or ask for a higher amount. Staff write one answer per question (and can add new papers); or, after approval, enter the new total, extra days and reason. The AI writes the email, staff check and send it, and the claim goes back to PA sent for the next reply. Fixed rules: every question answered; the new total is more than approved (above the cover left is a warning). Only new papers are attached. *(2026-12-30; tests: `server/test/b2.test.ts`, `e2e/follow-ups.spec.ts`)*
- [x] **B3:** Final claim: check the final bill and discharge summary, then send the final claim. After approval staff click "Start the final claim", upload both papers, and check what the AI read (new fields: admitted on, discharged on, bill number, bill total). Fixed rules: both papers confirmed, right patient, discharge not before admission, the two papers' dates agree (warning), bill total present, and a bill above the approved amount is a warning. Staff can still ask for more at discharge. The AI writes the final claim email; staff check and send it. *(2026-12-30; tests: `server/test/b3.test.ts`, `e2e/final-claim.spec.ts`)*
- [x] **B4:** Payments: record what the insurer paid and find missing money. Staff record each payment (amount, date, UTR) and each deduction on the settlement letter: collect from the patient, write off, or dispute. Fixed sums: missing = claimed − paid − collected from patient − written off (a dispute stays missing). Nothing missing gives Settled, otherwise Paid short, until the rest is paid or written off with a reason. A UTR can be recorded only once. A "Missing money" page lists claims paid short and final claims with no payment after 30 days (a hospital setting in `server/src/rules/money.ts`). Figures are typed by staff; the AI does not read settlement letters yet. *(2026-12-30; tests: `server/test/b4.test.ts`, `e2e/payments.spec.ts`)*
- [ ] **B5 (skipped for now, decided 2026-12-30):** Login comes later. Decided: many hospitals, each hospital's data kept separate, one staff role that can do the whole flow; no admin login yet. Before real patients: login and roles, separate data per hospital, encryption, backups, security review (privacy advice and a security test arranged by the team)
- [ ] **B6:** Real connections
  - [x] **Live policy lookup through Eka Care (NHCX)**, built and tested offline. Set `POLICY_MODE=eka` with Eka keys. Search by mobile number or member ID, the insurer's name from the NHCX payer list, then the eligibility check: in force today and cover left. Eka gives no validity dates, holder name, room rent limit or co-pay, so these stay "not known" and staff confirm the name. *(2026-12-30; tests: `server/test/b6.test.ts`)*
  - [ ] Try it against the Eka sandbox: needs an Eka account and API keys (console.eka.care), and maybe the hospital's HIP ID
  - [ ] PA email address for live payers: Eka gives the insurer's name and postal address, not an email. Either add each payer's email to the payer list, or send the PA request through NHCX (Eka "Submit Pre-auth") instead of email
  - [ ] Hospital mailbox (Gmail or Microsoft 365)

## To do next session

- [ ] Research: offer Anthropic Claude as a second AI choice beside Gemini (reading photos and PDFs, writing the PA email): what it supports, cost, accuracy on our sample papers with `npm run accuracy`
- [x] Research: real policy lookup. Found 2026-12-30: Eka Care's NHCX APIs (developer.eka.care/docs/nhcx) search policies by mobile, ABHA number or member ID, and check eligibility. Built as the live policy source (see B6)
- [ ] Review B1–B4 (built 2026-12-30, not committed yet), then commit on `develop`
- [ ] Later: let the AI read the insurer's settlement letter in B4 (staff type the figures for now)
