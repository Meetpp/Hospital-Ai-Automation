# Claims Desk (test version)

Claims Desk helps the insurance desk of a small hospital in India turn a patient's insurance papers into a complete **cashless pre-authorisation (PA) request**.

> **Test version.** Use made-up patients and papers only. There is no login yet, so the app only listens on `127.0.0.1`. **Do not deploy it.**

## What it does (Part A)

```
New claim → Find policy → Check policy → Upload papers → AI reads papers
→ Staff correct and confirm → AI writes the PA email → Staff approve → Send
```

| Step on screen | What staff do | What the app checks |
|---|---|---|
| **Policy** | Search by mobile or member ID, choose the policy, or type it in by hand | Policy covers today · name matches · cover left vs cost · room rent vs limit |
| **Papers** | Upload the policy card, photo ID, doctor's note and test report (photo or PDF). Check what the AI read, correct it, confirm | Real file type, 10 MB limit · all four papers confirmed · no hard-to-read detail left · name matches on every paper |
| **PA request** | Read the filled form, let the AI write the email, edit it, then **Approve and send** (email) or **Copy details / Mark as submitted** (website) | Every check above, plus an address for the TPA or insurer. Two clicks on send create one message |
| **History** | See who did what and when | |

Safety rules built in:
- The AI never sends, confirms or changes a confirmed detail. Staff do.
- The AI never guesses: a detail that is not on the paper is empty and shows as "Check with the insurer".
- Text inside a paper is treated as data, never as an instruction.
- Names, dates and amounts are checked by fixed code, not by the AI.
- API keys stay on the server and never reach the browser or the logs.

Part B (insurer replies, higher amounts, final claim, payments, login) is not built yet. See [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) and the checklist in [docs/PROGRESS.md](docs/PROGRESS.md).

## What it does (Part B, so far)

After the PA request is sent:

1. **Insurer reply:** upload the insurer's letter or paste their email. The AI reads it as approved, a question or denied. Staff check it; only then does the claim change.
2. **Follow-ups:** answer the insurer's question (one answer per question, plus any new papers), or ask for a higher amount after approval. The AI writes the email; staff check and send.
3. **Final claim:** when the patient goes home, upload the final bill and discharge summary, check what the AI read, and send the final claim.
4. **Payment:** record each payment and its deductions. Fixed sums show missing money; the **Missing money** page lists claims paid short or unpaid after 30 days.

## Start the app

Needs **Node 22+** and **Docker**.

```bash
cd claims-desk
cp .env.example .env      # every mode is "fake": no API key needed
npm install
npm run dev               # starts the database, adds the tables and sample payers, then the server and screens
```

Open **http://127.0.0.1:5180**.

| Part | Address |
|---|---|
| Screens (React) | http://127.0.0.1:5180 |
| Server (API) | http://127.0.0.1:4000 (health check: `/api/health`) |
| Database (PostgreSQL in Docker) | `127.0.0.1:5434`, database `claims`, user `claims`, password `claims` |

Browse the database in your browser with `npm run db:studio`.

### Use your own PostgreSQL instead of Docker

```bash
sudo -u postgres psql -c "CREATE ROLE claims LOGIN PASSWORD 'claims' CREATEDB;"
sudo -u postgres psql -c "CREATE DATABASE claims OWNER claims;"
sudo -u postgres psql -c "CREATE DATABASE claims_test OWNER claims;"
sed -i 's/localhost:5434/localhost:5432/' .env
npm run dev:local         # same as dev, without Docker
```

## Try it with the sample patients

Create a claim with one of these mobile numbers (all made up):

| Mobile | Patient | What you will see |
|---|---|---|
| 9000000001 | Neha Kapoor | All checks pass. Use her for the full journey |
| 9000000002 | Arun Das | Warning: cover left is lower than the cost |
| 9000000003 | Meena Joshi | Warning: room rent is above the limit |
| 9000000004 | Vikram Singh | Stopped: the policy has ended. Close the claim |
| 9000000005 | (none) | No policy found: type it in by hand |
| 9000000006 | Kavita and Rohan Nair | Two people share the number: choose the patient |

Sample papers for Neha, made for testing, are in [server/test/papers/](server/test/papers/): a policy card, a photo ID, a handwritten-style doctor's note and a tilted phone photo of a test report. Upload them on the Papers step.

With the fake AI, a file name containing `blur` gives a hard-to-read detail, and `fail` shows what happens when the AI cannot read a paper.

## Use the real AI (Gemini)

The fake AI gives fixed test answers. To read real photos and scans with Google Gemini:

1. Create a key at https://aistudio.google.com (Get API key → Create API key).
2. In `.env` set:
   ```
   AI_MODE=gemini
   GEMINI_API_KEY=your-key
   GEMINI_MODEL=gemini-2.5-flash
   ```
3. Restart `npm run dev`.

Gemini then reads each uploaded paper and writes the PA email. On the free tier Google may use what you send to improve its products: fine for made-up test papers, but real patient papers need a billing-enabled project and privacy advice first.

## Live policy lookup (Eka Care)

The app can find real policies through Eka Care's NHCX (National Health Claims Exchange) APIs instead of the made-up ones:

1. Create an account at https://console.eka.care, then Manage API Credentials, then create an API client.
2. In `.env` set `POLICY_MODE=eka`, `EKA_CLIENT_ID`, `EKA_CLIENT_SECRET` (and `EKA_HIP_ID` if Eka gives you one). It uses the Eka sandbox until you change `EKA_BASE_URL`.
3. Restart `npm run dev`. Policy search now asks the insurer live: is the policy in force today, and how much cover is left.

### Measure AI accuracy

```bash
npm run accuracy          # Gemini reads every paper in server/test/papers and is compared with expected.json
npm run accuracy -- --fake
```

It prints correct, wrong and missing fields for each paper. Last run with `gemini-2.5-flash`: **16 correct, 1 wrong, 0 missing (94%)**. The one wrong field was the doctor's advice copied in full ("… Admit for 3 days."), which staff trim while checking.

To add a paper: make a folder in `server/test/papers/` with `paper.png` (or `.jpg`, `.webp`, `.pdf`) and an `expected.json`. `npm -w server run papers:make` re-draws the sample papers from their `source.html`.

## Tests

```bash
npm test                  # 61 server tests (Vitest), on the separate claims_test database, fake mode, no network
npm run test:e2e          # Playwright: Neha's claim from new to PA sent, on desktop and a 360 px phone screen
npm run typecheck
```

`npm run test:e2e` starts its own server (port 4010) and screens (port 5190) on the test database, so it can run while the dev app is open. It uses the Chrome installed on the computer.

## How the code is laid out

```
claims-desk/
  docker-compose.yml      PostgreSQL 16
  .env.example            settings; copy to .env
  server/                 Node.js + Express + Prisma (TypeScript)
    prisma/               database tables, migrations, sample payers
    src/routes/           API routes, kept thin
    src/services/         claim steps: claims, policies, documents, PA request, history
    src/rules/            fixed checks, no AI: policy, papers, names, dates, file types
    src/providers/        swappable parts with one interface each:
      policy/             fake policy search now, Eka Care later
      ai/                 fake AI and Gemini, plus the prompts
      email/              fake sending now, Gmail or Microsoft 365 later
    test/                 Vitest tests and sample papers
    scripts/accuracy.ts   AI accuracy report
  web/                    React + Vite (TypeScript): pages, components, API client
  e2e/                    Playwright journey test
  storage/                uploaded papers, private, never in git
```

| Setting | Values |
|---|---|
| `AI_MODE` | `fake` (default) or `gemini` |
| `POLICY_MODE` | `fake` (Eka Care later) |
| `EMAIL_MODE` | `fake`: the email is saved and shown as "Test only: no email was sent" |

Pinned on purpose: Prisma 6 and TypeScript 5.9.
