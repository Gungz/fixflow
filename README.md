# FixFlow

**Text the symptom. Get a live repair board.**

FixFlow is an interactive troubleshooting and repair copilot for people standing in front of something broken. Describe a symptom in plain language (or paste a manual/support URL) and FixFlow returns a live, one-tap OpenUI diagnostic board instead of a wall of text: a safety gate, yes/no diagnostic branches, a tools checklist, an inline timer, sandbox-verified receipts, per-step recommendation sources, and an embedded video guide when a verified walkthrough exists.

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
| Trust an unverified error-code/spec answer | Luxor Sandbox runs a real verification and returns a visible receipt + `sandbox_id` |
| Wonder why the assistant said that | Every step card shows its **Source** footer: manual, Luxor verification, Nebius guidance, or safety rules |
| Dangerous advice mixed with DIY steps | Hazard gate short-circuits to `call_pro` before any DIY branch or paid verification call |
| Lose context when asking a friend/technician | Shareable live `/s/<slug>` board with persistent tools + session history |

### Expected benefit (assumptions made explicit)

> **These are planning assumptions, not measured study results.** We have not yet run a controlled time-and-outcome study; outside-user feedback is being collected during the hackathon.

- **Assumption:** a typical household troubleshooting episode takes ~15–30 minutes of searching manuals/forums/videos and translating advice into steps.
- **Assumption:** FixFlow can reduce the “find and structure the next safe step” portion to ~1–3 minutes for common symptoms (one diagnosis turn, plus verification when applicable).
- **Illustrative impact:** saving ~10–15 minutes per episode across ~10 episodes/month is ~100–150 minutes/month per household. At a support-desk/property-management level, faster safe triage could also reduce unnecessary dispatches, but that needs real operational data.
- **Cost control:** the hazard gate blocks external model/verification calls for `call_pro` cases; Luxor verification only runs when an error code or numeric spec is detected and a worker is configured.
- **Adoption barriers:** requires API credentials and a deployed Convex backend; SMS requires a Linq line (the demo uses a shared/free line where the phone must message first); Luxor verification requires a public HTTPS worker; live tunnel URLs are temporary. FixFlow is intentionally login-free, which makes sharing easy but means anyone with a board URL can view that session.

### Safety boundary

FixFlow is a helper, not a replacement for a licensed professional. Symptoms involving gas, smoke, burning, mains/high-voltage wiring, or structural risk are routed to a `call_pro` safety banner with no DIY diagnostic branches. Video notes reinforce safety boundaries (for example, never open an outdoor AC unit).

---

## What it does

- **OpenUI diagnostic board** — six registered components rendered from model-emitted OpenUI Lang, wrapped by `Board`:
  `SafetyBanner`, `DiagnosticBranch`, `ToolsChecklist`, `StepTimer`, `VerifyReceipt`, `VideoGuide`.
- **Per-step provenance** — `SourceFooter` + `BoardActionsProvider` show a clickable scraped-manual chip, `Luxor Sandbox · verified …`, and `Nebius AI · guidance` on step cards; safety banners cite `FixFlow safety rules`; receipt cards show the sandbox id.
- **Real sandbox verification** — a FastAPI worker runs constrained Python in a fresh Luxor Sandbox and returns the real `sandbox_id`; the board gets a `VerifyReceipt` with that exact id.
- **Manual URL context** — Firecrawl scrapes pasted URLs to markdown; the scraped URL/title is persisted and displayed as a source chip.
- **Video guides** — `VideoGuide` embeds privacy-enhanced YouTube, Vimeo, or direct video files. Videos come from curated symptom matches or real links found in scraped manual markdown; invented model-emitted video URLs are stripped.
- **Real-time sessions** — Convex stores boards, events, checked tools, and branch history; `/s/<slug>` updates live and is shareable without login.
- **SMS / iMessage via Linq** — signed inbound webhook (`standardwebhooks`), event-id idempotency, thread lookup/creation, YES/NO branch advancement, and an outbound reply with the `/s/<slug>` link.
- **Safe failure handling** — safety gate, OpenUI validation, deterministic fallback board, scrape-failure tolerance, and Luxor-failure tolerance without fabricated receipts.

---

## Live demo

> The public URL is a temporary Cloudflare quick tunnel for the demo window. If the tunnel rotates, update `NEXT_PUBLIC_APP_URL` on Convex and use the local URL for local checks.

- **App:** `https://soil-shame-exam-factor.trycloudflare.com` (local: `http://localhost:3000`)
- **E4 hero board** (sources + Luxor receipt + video):
  `https://soil-shame-exam-factor.trycloudflare.com/s/daikin-ac-blinking-e4-qpm5`
- **Lamp branch board** (sources + video):
  `https://soil-shame-exam-factor.trycloudflare.com/s/my-lamp-flickers-when-i-switch-it-on-d918`
- **Safety gate board** (`call_pro`, no DIY branch):
  `https://soil-shame-exam-factor.trycloudflare.com/s/i-smell-gas-near-the-stove-530u`
- **Firecrawl manual URL board**:
  `https://soil-shame-exam-factor.trycloudflare.com/s/check-this-manual-https-example-com-478t`

- [`NEXUS_SUBMISSION.md`](./NEXUS_SUBMISSION.md) — submission copy-paste answers (with honesty notes about Nexus usage).

**Presentation summary (30 seconds):** FixFlow turns a repair symptom into a live OpenUI board with safety checks, one-tap branches, a persistent checklist, a timer, a real Luxor Sandbox receipt, per-step source labels, and an embedded video guide. Convex keeps the board live and shareable; Firecrawl adds manual context; Nebius generates the OpenUI markup; Linq connects SMS to the same board.

---

## Architecture

```text
SMS / iMessage ──► Linq webhook (Convex HTTP, signed + idempotent)
                          │
Web form ─────────► Convex action: startDiagnosis / submitBranch
                          │
          ┌───────────────┼────────────────┬─────────────────────┐
          ▼               ▼                ▼                     ▼
   Safety gate      Firecrawl scrape   Luxor worker        Nebius Token Factory
   (call_pro?)      (if URL present)   (error code/spec)   (OpenUI Lang stream)
          │               │                │                     │
          └───────────────┴────────────────┴─────────────────────┘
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

- **Adapters with deterministic fakes** — Firecrawl, Nebius, Luxor, and Linq sit behind small adapters so the default test suite stays offline and deterministic while live smoke tests remain opt-in.
- **Model output is untrusted input** — Nebius must emit OpenUI Lang; FixFlow normalizes/validates markup, strips invented video URLs, injects only real `VerifyReceipt`/`VideoGuide` data from server context, and falls back to a safe board on failure.
- **Safety before spend** — `call_pro` hazards return before any Firecrawl/Luxor/Nebius call.
- **Provenance is derived, not invented** — source chips come from persisted session fields (`manualUrl`, `manualTitle`), persisted Luxor events (`luxorRunId`), and the known model label.
- **Why OpenUI** — the board is genuinely generative UI: the model emits component calls, the user taps a `DiagnosticBranch`, and the next turn emits a new board in the same session.

---

## Evidence and verification

Last verified on **Mon Dec 21, 2026** (local dev deployment `glad-malamute-408`).

### Offline checks (no credits spent, no SMS sent)

| Command | Observed result |
| :--- | :--- |
| `npm test` | **15 files / 83 tests passed** (Vitest: UI, Convex via `convex-test`, adapters, provenance/video, secrets scan) |
| `npm run test:worker` | **7 passed** (pytest with fake Luxor Sandbox) |
| `npm run typecheck` | Passed (`tsc --noEmit`) |
| `npm run lint` | Passed (ESLint) |
| `npm run build` | Passed (Next.js production build) |

Test coverage highlights: session creation and slug lookup, OpenUI render + fallback, branch progression, tool persistence, timer behavior, safety handling, Firecrawl URL path, Luxor receipt injection, Linq signature/idempotency/thread updates, source provenance chips, video URL parsing/embedding/injection, and secret scanning.

### Live smoke results (opt-in, real services)

| Command | Observed result |
| :--- | :--- |
| `npm run smoke:worker` | Worker `/health` → `{"ok":true}` |
| `npm run smoke:worker -- --verify` | Real Luxor Sandbox ran: `stdout=24`, returned a real `sandbox_id` |
| `npm run smoke:web -- --live --branch` | Nebius diagnosis + branch answer generated and persisted |
| `npm run smoke:safety` | Gas smell triggered `call_pro` with no Luxor call |
| `npm run smoke:luxor` | E4 diagnosis + real Luxor receipt persisted (latest verified board: `daikin-ac-blinking-e4-qpm5`, sandbox id `01a29702-5121-7a11-a870-25c60226f896`) |
| `npm run smoke:firecrawl -- --url "https://example.com" --diagnose` | Firecrawl scrape + URL diagnosis passed |
| `npm run smoke:linq` | Env preflight passed; unsigned webhook returned `401` |

---

## Setup and reproduction

### Prerequisites

- Node.js 20+ and npm
- Python 3.11+ and [`uv`](https://docs.astral.sh/uv/) for the Luxor worker
- A Convex account/deployment (`npx convex dev` creates a dev deployment)
- API keys for the services you want to exercise live:
  Nebius Token Factory, Firecrawl, Luxor, and Linq (SMS only)
- Optional for public/SMS testing: `cloudflared` or another HTTPS tunnel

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
npx convex env set LUXOR_WORKER_URL
npx convex env set NEXT_PUBLIC_APP_URL
```

`LUXOR_API_KEY` belongs on the worker process, not Convex. See [`SMOKE_TEST_SETUP.md`](./SMOKE_TEST_SETUP.md) for credential sources, Linq webhook creation, tunnel commands, and troubleshooting.

### 4. Start the Luxor worker

```bash
export LUXOR_API_KEY='<your-luxor-key>'
uv run --project worker uvicorn --app-dir worker verify:app --port 8787
curl http://localhost:8787/health   # expected: {"ok":true}
```

For live Convex actions, expose the worker over public HTTPS and set the base URL on Convex (the app appends `/verify` itself):

```bash
cloudflared tunnel --url http://localhost:8787
npx convex env set LUXOR_WORKER_URL 'https://<worker-tunnel>'
```

### 5. Start the web app

```bash
npm run dev
```

Open `http://localhost:3000`. For SMS replies, expose the app too and set the public base URL:

```bash
cloudflared tunnel --url http://localhost:3000
npx convex env set NEXT_PUBLIC_APP_URL 'https://<app-tunnel>'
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
| `LUXOR_API_KEY` / `LUXORAI_API_KEY` | worker process | Live verification | Legacy alias accepted by `worker/verify.py` |
| `LUXOR_WORKER_URL` | Convex env | Live verification | Public HTTPS base URL of the FastAPI worker |
| `LINQ_API_V3_API_KEY` | Convex env | SMS replies | Linq API key |
| `LINQ_WEBHOOK_SECRET` | Convex env | SMS webhook | `whsec_...` signing secret |
| `LINQ_PHONE_NUMBER` | — | Not used by current backend | Optional/future |
| `NEXT_PUBLIC_APP_URL` | Convex env | SMS links | Public app base URL used in Linq replies |
| `MONID_API_KEY` | — | Optional | Only if Monid is integrated (not required) |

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
```

---

## Configuration and model details

- **Board generation:** Nebius Token Factory OpenAI-compatible chat completions (SSE streaming) with model `zai-org/GLM-5.3-Flash` by default. The system prompt in `src/lib/prompts.ts` enforces OpenUI Lang, exact positional component signatures, one `DiagnosticBranch` per turn, safety levels, no invented `sandboxId`, and no invented video URLs.
- **Generative UI runtime:** `@openuidev/react-lang` + `@openuidev/lang-core` (`createLibrary`, `defineComponent`, `<Renderer />`).
- **Persistence:** Convex tables `sessions`, `events`, `linqWebhookEvents` (`convex/schema.ts`).
- **Manual scraping:** Firecrawl v2 `/scrape` with markdown output and truncation (`src/lib/firecrawl.ts`).
- **Verification:** FastAPI `POST /verify` (`worker/verify.py`) runs constrained Python in a fresh Luxor Sandbox via `luxor_ai.Sandbox` and returns `stdout`, `stderr`, `exit_code`, and `sandbox_id`.
- **Video providers:** YouTube (privacy-enhanced `youtube-nocookie.com/embed/<id>`), Vimeo, and direct `.mp4/.webm/.ogg/.mov/.m4v` files (`src/lib/videos.ts`).
- **SMS:** Linq v3 messages API + Standard Webhooks signature verification (`src/lib/linq.ts`, `convex/http.ts`).

---

## Failure cases and limitations

- **Invalid or failed model output:** OpenUI markup is validated; invalid output or provider errors fall back to a deterministic safe board (`buildFallbackMarkup`) rather than crashing the session.
- **Firecrawl failure:** diagnosis continues without manual context and records the scrape error; it does not invent a manual source.
- **Luxor worker failure:** diagnosis continues without a `VerifyReceipt`; a receipt is never fabricated.
- **Invented videos:** `VideoGuide` statements not matching a verified video URL from context are stripped.
- **Dangerous symptoms:** safety gate routes to `call_pro` and skips DIY branches and Luxor calls. The regex gate is intentionally conservative but cannot catch every hazardous situation; the board still tells users to stop for serious hazards.
- **SMS delivery:** the demo line is a shared/free Linq line, so the phone must message the line first; real SMS is a manual test and not part of the offline suite.
- **Public board URLs:** sessions are shareable by slug without login by design; do not put sensitive personal data into a symptom.
- **Video availability:** curated guides cover the E4 AC and flickering-lamp demo symptoms; other symptoms get a video only when a real link is present in scraped manual markdown. External embeds depend on provider availability.
- **Temporary demo hosting:** the live demo uses Cloudflare quick tunnels; production use needs stable hosting for the app and worker.
- **No controlled outcome study yet:** time-saved figures above are assumptions to validate with real outside users.

---

## Project structure

```text
convex/
  schema.ts              sessions, events, linqWebhookEvents tables and indexes
  sessions.ts            create, getBySlug, getByThread, toggleTool, appendEvent, webhook claims
  lib.ts                 slug/safety/initial-board helpers
  actions.ts             startDiagnosis + submitBranch actions
  http.ts                POST /webhooks/linq (signature + idempotency + replies)
src/
  app/
    page.tsx             landing page + symptom form
    s/[slug]/page.tsx    live shareable repair board
  lib/
    url.ts               URL detection for manual links
    firecrawl.ts         Firecrawl /v2/scrape adapter
    nebius.ts            Nebius OpenAI-compatible SSE streaming client
    luxor.ts             Luxor worker adapter + verification script builder
    linq.ts              Linq webhook verification/parsing + outbound send adapter
    prompts.ts           FixFlow system prompt + context messages
    sources.ts           per-step provenance chips (manual, Luxor, Nebius, safety)
    videos.ts            video URL parsing, curated guides, markdown extraction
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

