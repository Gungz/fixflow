# FixFlow

**Text the symptom. Get a live repair board.**

FixFlow is an interactive troubleshooting and repair copilot for people standing in front of something broken. Describe a symptom in plain language (or paste a manual/support URL) and FixFlow returns a live, one-tap OpenUI diagnostic board instead of a wall of text: a safety gate, yes/no diagnostic branches, a tools checklist, an inline timer, sandbox-verified receipts, per-step recommendation sources, and an embedded video guide when a transcript-verified walkthrough exists.

Every session has a shareable `/s/<slug>` link and updates in real time through Convex. The same flow works over web or SMS/iMessage via Linq.

---

## Why FixFlow

### Who it is for

- **Renters and homeowners** troubleshooting an appliance or household fixture without wanting to read a manual or forum thread.
- **Property managers / front-desk staff** who need to triage a tenant or customer report safely before dispatching a technician.
- **Repair-curious non-experts** who need one safe next step, not a 2,000-word AI answer.

### The problem

Repair advice today is fragmented and hard to act on:

1. People search manuals, forums, and videos and have to synthesize conflicting instructions themselves.
2. General-purpose chat assistants return paragraphs, hallucinate specs or error-code meanings, and rarely put safety first.
3. Users cannot tell **where a recommendation came from** or whether a value was actually verified.
4. Dangerous symptoms (gas, smoke, burning, mains wiring) can get buried under generic DIY steps.

### What changes for the user

| Before | With FixFlow |
| :--- | :--- |
| Read a wall of text and guess the next step | One live board with one-tap yes/no branches |
| Search for a manual/video separately | Paste a manual URL; Firecrawl scrapes it and the board links the source |
| Trust an unverified error-code/spec answer | FixFlow runs a real verification in an isolated sandbox and returns a visible receipt + `sandbox_id` |
| Wonder why the assistant said that | Every step card shows its **Source** footer: scraped repair source, FixFlow verification, AI guidance, or safety rules |
| Dangerous advice mixed with DIY steps | Hazard gate short-circuits to `call_pro` before any DIY branch or paid verification call |
| Lose context when asking a friend/technician | Shareable live `/s/<slug>` board with persistent tools + session history |

### Expected benefit (assumptions made explicit)

> **These are planning assumptions, not measured study results.** We have not yet run a controlled time-and-outcome study; outside-user feedback is being collected during the hackathon.

- **Assumption:** a typical household troubleshooting episode takes ~15–30 minutes of searching manuals/forums/videos and translating advice into steps.
- **Assumption:** FixFlow can reduce the “find and structure the next safe step” portion to ~1–3 minutes for common symptoms (one diagnosis turn, plus verification when applicable).
- **Illustrative impact:** saving ~10–15 minutes per episode across ~10 episodes/month is ~100–150 minutes/month per household. At a support-desk/property-management level, faster safe triage could also reduce unnecessary dispatches, but that needs real operational data.
- **Cost control:** the hazard gate blocks external model/verification calls for `call_pro` cases; verification only runs when a calculation, manual-backed error code, or numeric/manual fact is detected and a worker is configured.
- **Adoption barriers:** requires API credentials and a deployed Convex backend; SMS requires a Linq line (the demo uses a shared/free line where the phone must message first); live sandbox verification requires a Luxor API key on the Convex deployment (or an optional public HTTPS worker). FixFlow is intentionally login-free, which makes sharing easy but means anyone with a board URL can view that session.

### Safety boundary

FixFlow is a helper, not a replacement for a licensed professional. Symptoms involving gas, smoke, burning, mains/high-voltage wiring, or structural risk are routed to a `call_pro` safety banner with no DIY diagnostic branches. Video notes reinforce safety boundaries (for example, never open an outdoor AC unit).

---

## What it does

- **OpenUI diagnostic board** — six registered components rendered from model-emitted OpenUI Lang, wrapped by `Board`:
  `SafetyBanner`, `DiagnosticBranch`, `ToolsChecklist`, `StepTimer`, `VerifyReceipt`, `VideoGuide`.
- **Per-step provenance** — `SourceFooter` + `BoardActionsProvider` show a clickable scraped-source chip (title, host, and matched excerpt), `FixFlow verification`, and `AI guidance` on step cards; safety banners cite `FixFlow safety rules`; receipt cards show the sandbox id and the matched source excerpt.
- **Real sandbox verification** — a Convex Node action calls the official Luxor TypeScript SDK (`@luxorai/sandbox`) directly to run constrained Python in a fresh isolated sandbox and return the real `sandbox_id`; the board gets a `VerifyReceipt` with that exact id. An optional FastAPI worker (`worker/verify.py`) remains available as a local/self-hosted fallback. Verification scripts are built by:
  - deterministic calculations (`volts × amps`);
  - manual-backed error-code checks that require dynamically fetched source text, assert the error code appears in it, and print the matched line + source URL — there are no hardcoded error-code meanings or citations in the app;
  - a generic AI JSON planner that constructs a verification script for other manual/numeric facts when no deterministic rule applies, with unsafe/invalid scripts rejected before execution.
- **Dynamic repair-source discovery** — when no URL is provided and the symptom has an error-code or repair/spec cue, Firecrawl `/v2/search` finds candidate repair sources, ranks them (preferring service manuals and PDFs, filtering out social/QA hosts), and `/v2/scrape` fetches the first candidate whose text actually contains the error code. When `MONID_API_KEY` is configured, Monid's free TinyFish `/free/search` + `/free/fetch` endpoints act as an automatic fallback if Firecrawl is empty or fails. The source URL/title and a matched excerpt are persisted and displayed in the UI. Pasted URLs are scraped directly.
- **Video guides** — `VideoGuide` embeds privacy-enhanced YouTube, Vimeo, or direct video files. When `MONID_API_KEY` is configured, Monid's free YouTube `/free/youtube/search` finds candidates and `/free/youtube/transcript` verifies the transcript actually mentions the symptom/error code before embedding it (note shows `Transcript verified via Monid`). Otherwise videos come from curated symptom matches or real links found in scraped manual markdown; invented model-emitted video URLs are stripped.
- **Real-time sessions** — Convex stores boards, events, checked tools, and branch history; `/s/<slug>` updates live and is shareable without login.
- **SMS / iMessage via Linq** — signed inbound webhook (`standardwebhooks`), event-id idempotency, thread lookup/creation, YES/NO branch advancement, and an outbound reply with the `/s/<slug>` link.
- **Safe failure handling** — safety gate, OpenUI validation, deterministic fallback board, source-search/scrape-failure tolerance, and verification-failure tolerance without fabricated receipts.

---

## Live demo

> The app is hosted on Vercel and backed by the Convex cloud deployment, so there is no tunnel to keep alive. Local development still runs at `http://localhost:3000`.

- **App:** `https://fixflow-teal.vercel.app`
- **E4 hero board** (dynamic Firecrawl source + real Luxor verification receipt + Monid-verified video):
  `https://fixflow-teal.vercel.app/s/daikin-ac-blinking-e4-802q`
- **Lamp branch board** (sources + video):
  `https://fixflow-teal.vercel.app/s/my-lamp-flickers-when-i-switch-it-on-d918`
- **Safety gate board** (`call_pro`, no DIY branch):
  `https://fixflow-teal.vercel.app/s/i-smell-gas-near-the-stove-530u`
- **Firecrawl manual URL board**:
  `https://fixflow-teal.vercel.app/s/check-this-manual-https-example-com-478t`

- [`NEXUS_SUBMISSION.md`](./NEXUS_SUBMISSION.md) — submission copy-paste answers (with honesty notes about Nexus usage).

**Presentation summary (30 seconds):** FixFlow turns a repair symptom into a live OpenUI board with safety checks, one-tap branches, a persistent checklist, a timer, a real verification receipt, per-step source labels, and an embedded video guide. Convex keeps the board live and shareable; Firecrawl discovers and scrapes repair sources; Monid searches YouTube and verifies the walkthrough transcript; the AI model generates the OpenUI markup; Linq connects SMS to the same board.

---

## Architecture

```text
SMS / iMessage ──► Linq webhook (Convex HTTP, signed + idempotent)
                          │
Web form ─────────► Convex action: startDiagnosis / submitBranch
                          │
          ┌───────────────┼────────────────────┬─────────────────────┐
          ▼               ▼                    ▼                     ▼
   Safety gate      Firecrawl search     Luxor sandbox (SDK)   AI board model
   (call_pro?)      + scrape source      (verified script)     (OpenUI Lang stream)
          │               │                    │                     │
          │               │            ▲       │                     │
          │               └────────────┼───────┘                     │
          │                            │                             │
          │             Verification request planning                │
          │       (calculation / manual assertion / AI planner)      │
          └────────────────────────────┴─────────────────────────────┘
                          ▼
              OpenUI validation + deterministic injection
              (VerifyReceipt, VideoGuide, fallback if invalid)
                          ▼
              Convex sessions/events (real-time)
                          ▼
              Next.js /s/<slug> board
              (OpenUI Renderer + per-step SourceFooter)
```

### Key engineering decisions

- **Adapters with deterministic fakes** — Firecrawl, the AI model client, the Luxor verification runner (direct Convex Node action or optional worker), and Linq sit behind small adapters so the default test suite stays offline and deterministic while live smoke tests remain opt-in.
- **Model output is untrusted input** — the AI model must emit OpenUI Lang; FixFlow normalizes/validates markup, strips invented video URLs, injects only real `VerifyReceipt`/`VideoGuide` data from server context, and falls back to a safe board on failure.
- **Safety before spend** — `call_pro` hazards return before any Firecrawl, verification, or AI call.
- **Verification is layered and honest** — error codes are verified only against dynamically fetched source text; no error-code meanings or citations are bundled in the app. The sandbox asserts the code appears in the matched source excerpt and prints the line + URL; generic facts can be planned by the AI planner but are validated against an allowlist before running. Failed checks produce no receipt.
- **Provenance is derived, not invented** — source chips come from persisted session fields (`manualUrl`, `manualTitle`, `manualExcerpt`), persisted verification events (`luxorRunId`), and the neutral UI labels.
- **No agentic framework** — FixFlow makes direct OpenAI-compatible chat completion calls with explicit prompts: one streaming call for OpenUI board generation and one optional non-streaming JSON call for the verification planner. Orchestration, safety gating, validation, and persistence are deterministic TypeScript/Convex code.
- **Why OpenUI** — the board is genuinely generative UI: the model emits component calls, the user taps a `DiagnosticBranch`, and the next turn emits a new board in the same session.

---

## Evidence and verification

Last verified on **Mon Dec 21, 2026** (local dev deployment `glad-malamute-408`).

### Offline checks (no credits spent, no SMS sent)

| Command | Observed result |
| :--- | :--- |
| `npm test` | **17 files / 112 tests passed** (Vitest: UI, Convex via `convex-test`, adapters, provenance/video, verification planner/manual checks, dynamic source search/ranking, Monid gateway/video transcript verification, secrets scan) |
| `npm run test:worker` | **7 passed** (pytest with fake sandbox worker) |
| `npm run typecheck` | Passed (`tsc --noEmit`) |
| `npm run lint` | Passed (ESLint) |
| `npm run build` | Passed (Next.js production build) |

Test coverage highlights: session creation and slug lookup, OpenUI render + fallback, branch busy state + progression, tool persistence, timer behavior, safety handling, Firecrawl search + URL scrape paths, Monid YouTube search/transcript verification + TinyFish fallback adapters, dynamic source ranking/excerpts, verification receipt injection, Linq signature/idempotency/thread updates, source provenance chips, video URL parsing/embedding/injection, and secret scanning.

### Live smoke results (opt-in, real services)

| Command | Observed result |
| :--- | :--- |
| `npm run smoke:worker` | Worker `/health` → `{"ok":true}` |
| `npm run smoke:worker -- --verify` | Real sandbox ran: `stdout=24`, returned a real `sandbox_id` |
| `npm run smoke:web -- --live --branch` | AI diagnosis + branch answer generated and persisted |
| `npm run smoke:safety` | Gas smell triggered `call_pro` with no verification call |
| `npm run smoke:luxor` | E4 diagnosis auto-discovered a Daikin service manual via Firecrawl search, persisted its excerpt, returned a real receipt from the direct Luxor SDK Convex action, and embedded a Monid transcript-verified video (latest verified board: `daikin-ac-blinking-e4-802q`, sandbox id `01a29782-a16b-7045-b2e4-6252e8df2e99`) |
| `npm run smoke:firecrawl -- --url "https://example.com" --diagnose` | Firecrawl scrape + URL diagnosis passed |
| `npm run smoke:linq` | Env preflight passed; unsigned webhook returned `401` |
| `npm run smoke:monid` | Passed: Monid free YouTube search returned 5 candidates and verified a Daikin E4 transcript (`gZKbkLISLrk`, 4,800 chars); uses only free Monid endpoints (`maxCost: 0`) |

---

## Setup and reproduction

### Prerequisites

- Node.js 20+ and npm
- Python 3.11+ and [`uv`](https://docs.astral.sh/uv/) only if you want to run the optional FastAPI worker
- A Convex account/deployment (`npx convex dev` creates a dev deployment)
- API keys for the services you want to exercise live:
  Nebius Token Factory, Firecrawl, Luxor, Linq (SMS only), and optional Monid (free YouTube/TinyFish endpoints)
- Optional for production: a Vercel account for the Next.js frontend (or any Node host)

### 1. Install and configure local env

```bash
npm install
cp .env.example .env.local   # never commit .env.local
# Fill local values in .env.local
```

### 2. Link Convex and push functions

```bash
npx convex dev
```

Keep this running. It writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` into `.env.local` and deploys the schema/functions/webhook to your dev deployment.

Until `NEXT_PUBLIC_CONVEX_URL` is present, `/` and `/s/<slug>` render a setup notice instead of calling Convex.

### 3. Set backend secrets on Convex

Convex actions/webhooks do not read local `.env.local`. Set values on the deployment:

```bash
npx convex env set NEBIUS_API_KEY
npx convex env set NEBIUS_BASE_URL
npx convex env set NEBIUS_MODEL
npx convex env set FIRECRAWL_API_KEY
npx convex env set LINQ_API_V3_API_KEY
npx convex env set LINQ_WEBHOOK_SECRET
npx convex env set LUXOR_API_KEY
npx convex env set NEXT_PUBLIC_APP_URL
```

`LUXOR_API_KEY` on Convex enables the direct Luxor TypeScript SDK action (`convex/luxorNode.ts`). If you prefer the optional FastAPI worker instead, set `LUXOR_WORKER_URL` on Convex to its public HTTPS base URL and keep the key on the worker process. See [`SMOKE_TEST_SETUP.md`](./SMOKE_TEST_SETUP.md) for credential sources, Linq webhook creation, and troubleshooting.

### 4. Optional: run the local Luxor worker

Only needed if you are not using the direct Convex SDK action or want to test the worker locally:

```bash
export LUXOR_API_KEY='<your-luxor-key>'
uv run --project worker uvicorn --app-dir worker verify:app --port 8787
curl http://localhost:8787/health   # expected: {"ok":true}
```

### 5. Start the web app

```bash
npm run dev
```

Open `http://localhost:3000`. For SMS replies, set `NEXT_PUBLIC_APP_URL` on Convex to the public app base URL (for example `https://fixflow-teal.vercel.app`).

### 6. Deploy the frontend (Vercel)

```bash
npx vercel login
npx vercel link --project fixflow
npx vercel env add NEXT_PUBLIC_CONVEX_URL production
npx vercel --prod
```

Only `NEXT_PUBLIC_CONVEX_URL` is needed at build time; all backend secrets stay in Convex env. After deploying, point Convex at the live URL:

```bash
npx convex env set NEXT_PUBLIC_APP_URL 'https://<your-app>.vercel.app'
```

Configure the Linq webhook to point at:

```text
https://<your-convex-site-url>/webhooks/linq
```

### Environment variables

| Variable | Where it lives | Required? | Notes |
| :--- | :--- | :--- | :--- |
| `CONVEX_DEPLOYMENT` | local `.env.local` | Yes | Written by `npx convex dev` |
| `NEXT_PUBLIC_CONVEX_URL` | local `.env.local` | Yes | Written by `npx convex dev` |
| `NEBIUS_API_KEY` | Convex env | Live diagnosis | Nebius Token Factory key |
| `NEBIUS_BASE_URL` | Convex env | Defaults to `https://api.tokenfactory.nebius.com/v1/` | OpenAI-compatible endpoint |
| `NEBIUS_MODEL` | Convex env | Defaults to `zai-org/GLM-5.3-Flash` | Override if your account prefers another model |
| `FIRECRAWL_API_KEY` | Convex env | Live manual URL scraping | Firecrawl v2 `/scrape` |
| `LUXOR_API_KEY` / `LUXORAI_API_KEY` | Convex env (or worker process) | Live verification | Enables direct Luxor Sandbox SDK action; legacy alias also accepted by `worker/verify.py` |
| `LUXOR_WORKER_URL` | Convex env | Optional | Public HTTPS base URL of the optional FastAPI worker; not needed when the direct SDK action is enabled |
| `LINQ_API_V3_API_KEY` | Convex env | SMS replies | Linq API key |
| `LINQ_WEBHOOK_SECRET` | Convex env | SMS webhook | `whsec_...` signing secret |
| `LINQ_PHONE_NUMBER` | — | Not used by current backend | Optional/future |
| `NEXT_PUBLIC_APP_URL` | Convex env | SMS links | Public app base URL used in Linq replies |
| `MONID_API_KEY` | Convex env + local `.env.local` | Optional (Burn The Chat bonus) | Free Monid YouTube search/transcript video verification + TinyFish source-search/fetch fallback |

Never commit `.env.local` or real keys. The repository ignores `.env*` except `.env.example`.

### Run the offline checks

```bash
npm test
npm run test:worker
npm run typecheck
npm run lint
npm run build
```

### Run opt-in live smoke tests

These call real services and may spend credits or create Convex records:

```bash
npm run smoke:worker
npm run smoke:worker -- --verify
npm run smoke:web
npm run smoke:web -- --live --branch
npm run smoke:safety
npm run smoke:luxor
npm run smoke:firecrawl -- --url "https://example.com" --diagnose
npm run smoke:linq
npm run smoke:monid
```

---

## Configuration and model details

- **Board generation:** Nebius Token Factory OpenAI-compatible chat completions (SSE streaming) with model `zai-org/GLM-5.3-Flash` by default. The system prompt in `src/lib/prompts.ts` enforces OpenUI Lang, exact positional component signatures, one `DiagnosticBranch` per turn, safety levels, no invented `sandboxId`, and no invented video URLs.
- **Verification planning:** deterministic TypeScript rules build calculations and manual-backed scripts. When no rule matches but a symptom has a verification cue (manual/spec/numeric), a non-streaming AI JSON call can propose `{ needed, label, code }`; the proposal is rejected unless it is a short, safe, print-producing Python script (`src/lib/verification.ts`, `validateVerificationRequest`). There is no autonomous agent loop or agent framework.
- **Generative UI runtime:** `@openuidev/react-lang` + `@openuidev/lang-core` (`createLibrary`, `defineComponent`, `<Renderer />`).
- **Persistence:** Convex tables `sessions`, `events`, `linqWebhookEvents` (`convex/schema.ts`).
- **Manual discovery and scraping:** Firecrawl v2 `/search` finds candidate repair sources when no URL is provided, then `/scrape` fetches markdown (truncated for context); the URL, title, and matched excerpt are persisted (`src/lib/firecrawl.ts`, `src/lib/orchestrator.ts`). With `MONID_API_KEY`, Monid TinyFish `/free/search` and `/free/fetch` are used as a fallback when Firecrawl returns nothing or fails (`src/lib/monid.ts`).
- **Verification:** Convex Node action `internal.luxorNode.verifySandbox` (`convex/luxorNode.ts`) runs constrained Python in a fresh isolated sandbox via `@luxorai/sandbox` and returns `stdout`, `stderr`, `exit_code`, and `sandbox_id`. The optional FastAPI `POST /verify` (`worker/verify.py`) does the same with `luxor_ai.Sandbox`.
- **Video providers:** YouTube (privacy-enhanced `youtube-nocookie.com/embed/<id>`), Vimeo, and direct `.mp4/.webm/.ogg/.mov/.m4v` files (`src/lib/videos.ts`). With `MONID_API_KEY`, Monid `sft /free/youtube/search` + `/free/youtube/transcript` discover and verify a walkthrough before it is embedded; curated guides remain the fallback.
- **SMS:** Linq v3 messages API + Standard Webhooks signature verification (`src/lib/linq.ts`, `convex/http.ts`).

---

## Failure cases and limitations

- **Invalid or failed model output:** OpenUI markup is validated; invalid output or provider errors fall back to a deterministic safe board (`buildFallbackMarkup`) rather than crashing the session.
- **Firecrawl failure:** if Monid is configured, diagnosis falls back to Monid TinyFish search/fetch; otherwise it continues without manual context and records the error. It never invents a manual source.
- **Verification worker failure:** diagnosis continues without a `VerifyReceipt`; a receipt is never fabricated.
- **Verification limits:** error-code checks only pass when the dynamically fetched source text contains the code; the receipt quotes the matched line and source URL. Search ranking and excerpts can still be imperfect or model-specific manuals can differ, and no hardcoded fallback meaning is used. The AI planner is constrained to a safe Python allowlist and runs inside the sandbox, but its proposed fact should still be treated as grounded only in the supplied symptom/manual.
- **Invented videos:** `VideoGuide` statements not matching a verified video URL from context are stripped.
- **Dangerous symptoms:** safety gate routes to `call_pro` and skips DIY branches and verification calls. The regex gate is intentionally conservative but cannot catch every hazardous situation; the board still tells users to stop for serious hazards.
- **SMS delivery:** the demo line is a shared/free Linq line, so the phone must message the line first; real SMS is a manual test and not part of the offline suite.
- **Public board URLs:** sessions are shareable by slug without login by design; do not put sensitive personal data into a symptom.
- **Video availability:** with Monid configured, a walkthrough is embedded only when a candidate transcript mentions the symptom/error code; otherwise curated guides cover the E4 AC and flickering-lamp demo symptoms, and other symptoms get a video only when a real link is present in scraped manual markdown. External embeds and Monid's free tier limits depend on provider availability.
- **Hosting:** the live demo runs on Vercel (`fixflow-teal.vercel.app`) with Convex Cloud and direct Luxor SDK verification, so no tunnel or worker host is required.
- **No controlled outcome study yet:** time-saved figures above are assumptions to validate with real outside users.

---

## Project structure

```text
convex/
  schema.ts              sessions, events, linqWebhookEvents tables and indexes
  sessions.ts            create, getBySlug, getByThread, toggleTool, appendEvent, webhook claims
  lib.ts                 slug/safety/initial-board helpers
  actions.ts             startDiagnosis + submitBranch actions
  luxorNode.ts           "use node" action running verification via @luxorai/sandbox
  http.ts                POST /webhooks/linq (signature + idempotency + replies)
src/
  app/
    page.tsx             landing page + symptom form
    s/[slug]/page.tsx    live shareable repair board
  lib/
    url.ts               URL detection for manual links
    firecrawl.ts         Firecrawl /v2/search + /v2/scrape adapters
    monid.ts             Monid /v1/run adapter: free YouTube search/transcript + TinyFish fallback
    nebius.ts            OpenAI-compatible SSE streaming client
    luxor.ts             verification worker adapter + manual-backed script builder
    linq.ts              Linq webhook verification/parsing + outbound send adapter
    prompts.ts           FixFlow system prompt, verification planner prompt, context messages
    error-codes.ts       empty dataset module (no hardcoded error-code meanings/citations)
    sources.ts           per-step provenance chips (source, verification, AI, safety)
    videos.ts            video URL parsing, curated guides, markdown extraction
    verification.ts      generic AI verification planner + safe-plan validation
    orchestrator.ts      safety gate, validation, fallback, receipt/video injection, runTurn
  components/
    NewSessionForm.tsx
    ConvexGate.tsx
    openui/
      registry.ts        OpenUI component registry
      RepairBoard.tsx    OpenUI Renderer + error fallback
      SafetyBanner.tsx, DiagnosticBranch.tsx, ToolsChecklist.tsx,
      StepTimer.tsx, VerifyReceipt.tsx, VideoGuide.tsx, SourceFooter.tsx,
      Board.tsx, context.tsx
worker/
  verify.py              FastAPI POST /verify using luxor_ai.Sandbox
  tests/test_verify.py   pytest tests with a fake Sandbox
  pyproject.toml         uv project + dev dependencies
scripts/
  smoke.mjs              opt-in live smoke tests
tests/                   offline Vitest suites
demos/                   per-event demo prep docs
```

---

## Documentation index

- [`SMOKE_TEST_SETUP.md`](./SMOKE_TEST_SETUP.md) — credential setup, Linq webhook, tunnels, troubleshooting.
- [`NEXUS_SUBMISSION.md`](./NEXUS_SUBMISSION.md) — submission copy-paste answers and honesty notes.
- [`SKILLS_AUDIT.md`](./SKILLS_AUDIT.md) — skills audit findings and remaining gaps.

## License

This project is open source and licensed under the [MIT License](./LICENSE).

