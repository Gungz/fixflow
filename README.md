# FixFlow

FixFlow is an interactive troubleshooting and repair copilot. Describe a broken symptom (or paste a manual URL) and get a streaming, one-tap diagnostic board with safety banners, yes/no branches, a persistent tools checklist, inline timers, and sandbox-verified receipts.

## Current status — Phases 1–4 complete offline (test-first)

- Next.js 16 + React 19 + TypeScript scaffold with OpenUI (`@openuidev/react-lang` / `@openuidev/lang-core`).
- Five FixFlow OpenUI components registered in `src/components/openui/registry.ts`: `SafetyBanner`, `DiagnosticBranch`, `ToolsChecklist`, `StepTimer`, `VerifyReceipt` (wrapped by the `Board` root container).
- Convex schema and core functions in `convex/schema.ts` and `convex/sessions.ts`: session creation with unique slug, lookup by slug/thread, tool persistence, event appends, and Linq webhook idempotency claims.
- Landing page (`/`) creates a session through Convex, starts diagnosis, and navigates to `/s/<slug>`; the shareable board renders live session state and submits branch answers through the Convex action.
- Phase 2 adapters and orchestrator in `src/lib/`: URL detection, Firecrawl scrape adapter, Nebius streaming client, FixFlow system prompt, safety gating, OpenUI validation, and fallback boards.
- `convex/actions.ts`: `startDiagnosis` and `submitBranch` actions run Firecrawl (when a URL is present), Luxor verification (when configured and needed), and Nebius; they block DIY steps for `call_pro` hazards before calling external services and persist boards/events.
- Phase 3: `worker/verify.py` FastAPI `POST /verify` runs constrained Python in a fresh Luxor Sandbox and returns the real `sandbox_id`; `src/lib/luxor.ts` detects error codes/numeric specs, calls the worker, and `orchestrator.ts` injects a real `VerifyReceipt` and passes verification context to Nebius. Luxor events are persisted with `luxorRunId`.
- Phase 4: `convex/http.ts` serves `POST /webhooks/linq` with Standard Webhooks signature verification, event-id idempotency, `by_linq_thread` lookup/creation, YES/NO branch advancement, and outbound replies containing the live `/s/<slug>` link via `src/lib/linq.ts`.
- Offline automated tests cover Phase 1–4 acceptance items: session creation, OpenUI render + fallback, branch progression, tool persistence, timer behavior, safety handling, Firecrawl URL path, Luxor verification receipt, Linq signature/idempotency/thread updates, and secret/build safety.

Live smoke tests and public deployment remain gated on credentials and user verification. External calls sit behind adapters with deterministic fakes in the default test suite.

## Setup

See [`SMOKE_TEST_SETUP.md`](./SMOKE_TEST_SETUP.md) for the step-by-step manual setup, credential sources, tunnels, and gated live smoke-test checklist. See [`SKILLS_AUDIT.md`](./SKILLS_AUDIT.md) for the skills audit findings and remaining gaps.

```bash
npm install
cp .env.example .env.local
# Fill local values in .env.local (never commit it)
npx convex dev
```

`npx convex dev` creates/links a Convex deployment and writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` into `.env.local`. Set backend secrets on the deployment with `npx convex env set NAME value`.

Until `NEXT_PUBLIC_CONVEX_URL` is present, `/` and `/s/<slug>` render a setup notice instead of calling Convex.

## Scripts

```bash
npm run dev         # start Next.js dev server
npm test            # offline Vitest suite (UI, Convex via convex-test, adapters, secrets scan)
npm run test:worker # offline pytest suite for the Luxor FastAPI worker (uv)
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm run build       # production build
```

Run the Luxor worker locally with `uv run --project worker uvicorn --app-dir worker verify:app --port 8787` and point `LUXOR_WORKER_URL=http://localhost:8787` at it. It requires `LUXOR_API_KEY` in the environment (the legacy `LUXORAI_API_KEY` alias is also accepted).

The default test suite is offline and deterministic: it does not send SMS, scrape pages, or spend API credits. Live smoke tests will be added separately and opt-in.

## Structure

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
    orchestrator.ts      safety gate, validation, fallback, receipt injection, runTurn
  components/
    NewSessionForm.tsx
    ConvexGate.tsx
    openui/
      registry.ts        OpenUI component registry
      RepairBoard.tsx    OpenUI Renderer + error fallback
      SafetyBanner.tsx, DiagnosticBranch.tsx, ToolsChecklist.tsx,
      StepTimer.tsx, VerifyReceipt.tsx, Board.tsx, context.tsx
worker/
  verify.py              FastAPI POST /verify using luxor_ai.Sandbox
  tests/test_verify.py   pytest tests with a fake Sandbox
  pyproject.toml         uv project + dev dependencies
```

## Environment variables

See `.env.example` for the canonical list. Never commit `.env` or `.env.local`; the repository ignores `.env*` except `.env.example`.
