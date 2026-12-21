# FixFlow — 4-in-1 Hackathon Engineering Briefing (`opencode` Handover)

> **Instructions for the Coding Agent:** Treat this document as the single source of truth for scaffolding, building, verifying, and preparing **FixFlow** from a **fresh public GitHub repository**. Work sequentially through the Build Phases, keep changes minimal and shippable, and never commit secrets or `.env` files. **Setup decision (Dec 19, 2026):** run coding sessions directly with `opencode` from the repo root; the user opted out of launching through `nexus opencode`. Note that the Fireworks Ultra-Fast Buildathon proof still lists Nexus usage screenshots, so skipping Nexus may affect that track's submission evidence.

---

## 1. Mission & Target Hackathons (4-in-1 Build)

**FixFlow** is an **Interactive Troubleshooting & Repair Copilot**: a user texts a broken symptom (or pastes a manual/error-code URL) via SMS/iMessage or web, and receives a **streaming, one-tap diagnostic board** instead of a wall of text—complete with safety warnings, Yes/No branching buttons, a tools checklist, an inline countdown timer, and **sandbox-verified** spec/manual lookups.

**One-line pitch (175 chars):**
> FixFlow turns messy repair texts into a live, one-tap diagnostic board—text a problem via Linq, get streaming OpenUI steps powered by Nebius, and verify specs in Luxor Sandbox.

| Hackathon | Deadline (WIB) | Deadline (PT / UTC) | Required Proof / Artifacts |
| :--- | :--- | :--- | :--- |
| **Merry Shipmas** (NERDCONF) | **Mon, Dec 21 · 14:59 WIB** *(extended)* | Sun, Dec 20 · 23:59 PT / Mon, Dec 21 · 07:59 UTC | Live public URL, fresh repo (or declare prior code), 2/2/1 peer feedback gate, **1+ real outside user**, **Linq** challenge integration, **Nebius** + **Luxor Sandbox** power-ups. |
| **Fireworks Ultra-Fast Buildathon** | **Mon, Dec 21 · 11:59 WIB** | Sun, Dec 20 · 20:59 PST | New project built Dec 14–20 with **Fireworks Nexus**, public GitHub repo, 180-char overview, **human-narrated demo video (NO AI voiceovers)**, 2 redacted Nexus screenshots (`Analytics → Usage` & `Savings`). |
| **Burn The Chat** (OpenUI) | **Mon, Dec 21 · 14:59 WIB** | Sun, Dec 20 · 23:59 PT | Application track using **OpenUI** streaming generative UI, 2-minute max demo video (YouTube/Loom), public X or LinkedIn post tagging `@openuidev`. *(**Monid** integrated: free YouTube search/transcript video verification + TinyFish source fallback; set `MONID_API_KEY` and verify live for the \$1,500 bonus.)* |
| **Build Break** (Convex, W1) | **Mon, Dec 21 · 14:59 WIB** | Sun, Dec 20 · 23:59 PT | **Convex** + ≥1 Build Break partner (use **Firecrawl** for scraping manual/support URLs), public GitHub repo, live URL, **`hackathon.md`** at repo root. *(W2–W5 continue through Jan 15, 2027.)* |

---

## 2. Core User Stories & Acceptance Criteria

1. **Text-to-Repair Entry (Linq + Convex):**
   - **Story:** As a user with busy hands, I want to text a symptom (e.g., *"Daikin AC blinking E4"*) to a Linq SMS/iMessage number and immediately get a 1-line check plus a live link (`fixflow.app/s/<slug>`).
   - **AC:** Linq webhook creates a `sessions` row in Convex with a unique `slug`; replying `YES`, `NO`, or `DONE` over SMS updates the exact same Convex session and pushes the next step to the web UI in real time.
2. **Hands-Free Generative UI (Nebius + OpenUI):**
   - **Story:** As a user standing in front of broken equipment, I want the AI response to stream as thumb-friendly interactive cards instead of paragraphs.
   - **AC:** Nebius Token Factory (OpenAI-compatible API) streams **OpenUI Lang** into the 5 registered components; tapping a `DiagnosticBranch` button triggers the next diagnostic turn; checked tools persist across reloads.
3. **Verified Spec & Manual Checks (Luxor Sandbox + Firecrawl):**
   - **Story:** As a cautious DIY fixer, I want error-code lookups, manual excerpts, and unit/electrical calculations executed inside an isolated sandbox rather than guessed by an LLM.
   - **AC:** Queries involving a manual URL or numeric spec invoke **Firecrawl** (if scraping a web page) and/or **Luxor Sandbox** (`luxor_ai.Sandbox`), returning a `VerifyReceipt` card showing exact `stdout` and the real **`sandbox_id`**. High-voltage/gas/structural risks trigger `SafetyBanner(level="call_pro")`.
4. **Shareable Escalation (Convex):**
   - **Story:** As a user who gets stuck, I want to share `fixflow.app/s/<slug>` with a friend or technician so they see everything already tried without login.
   - **AC:** Opening `/s/<slug>` from a second browser loads full live `events`, checked tools, and `VerifyReceipt` cards without authentication.

---

## 3. Architecture & Tech Stack

- **Coding Agent:** OpenCode V2 (`opencode`, run from repo root; Fireworks Nexus optional per user decision)
- **Frontend & Streaming UI:** React / Next.js + **OpenUI** (current API uses `@openuidev/react-lang` with `createLibrary`, `defineComponent`, and `<Renderer />`; skill installed at `.agents/skills/openui`; verify exact installed package versions/exports before writing `registry.ts`)
- **Backend & Real-Time State:** **Convex** (database, real-time queries/mutations, HTTP actions for Linq webhook)
- **LLM Inference:** **Nebius Token Factory** (OpenAI-compatible base URL, fast open-weight model)
- **Isolated Verification Compute:** **Luxor Sandbox** (`worker/verify.py`, Python 3.10+ FastAPI or lightweight HTTP endpoint calling `luxor_ai.Sandbox`; Luxor CLI installer does not support Intel macOS `x86_64`, so use the Python SDK on this machine)
- **SMS / iMessage Channel:** **Linq** sandbox API (`linqapp.com/s/events/merry-shipmas`)
- **Build Break Partner:** **Firecrawl** (scrapes manufacturer support/manual pages when a URL is provided)
- **Bonus integration:** **Monid** tool gateway — free YouTube search + transcript verification for `VideoGuide`, with TinyFish search/fetch fallback (Burn The Chat's \$1,500 cash bonus; activate with `MONID_API_KEY`)

**Data flow:**
1. User submits symptom via **Web** or **Linq SMS webhook** → Convex creates/updates `sessions` + appends user `events`.
2. Convex action calls **Firecrawl** (if URL present) and/or **Luxor Sandbox** `/verify` (if math/spec/manual check needed).
3. Convex action calls **Nebius Token Factory** with symptom, history, and any verified `luxorResult` → receives streaming **OpenUI Lang** markup.
4. Latest `openuiMarkup` is saved on `sessions` and streamed to the browser UI; if source was `linq`, send a concise 1–2 line SMS reply + live `/s/<slug>` link back through Linq.

---

## 4. Target Repository Structure

```text
fixflow/
├── README.md                  # Setup, live URL, architecture, disclosed tools/credits
├── hackathon.md               # Generated/maintained by Build Break skill
├── .env.example               # All required env var names (no real secrets)
├── convex/
│   ├── schema.ts              # sessions + events tables (see Section 5)
│   ├── sessions.ts            # queries/mutations (create, getBySlug, toggleTool, appendEvent)
│   ├── http.ts                # POST /webhooks/linq handler
│   └── actions.ts             # Nebius + Luxor + Firecrawl orchestration actions
├── src/
│   ├── components/openui/     # 5 custom OpenUI components (see Section 6)
│   │   ├── SafetyBanner.tsx
│   │   ├── DiagnosticBranch.tsx
│   │   ├── ToolsChecklist.tsx
│   │   ├── StepTimer.tsx
│   │   ├── VerifyReceipt.tsx
│   │   └── registry.ts        # OpenUI component registration map
│   ├── lib/
│   │   ├── prompts.ts         # Nebius system prompt enforcing OpenUI Lang
│   │   └── linq.ts            # Linq outbound reply helper
│   └── app/
│       ├── page.tsx           # Landing page + quick symptom/URL input
│       └── s/[slug]/page.tsx  # Live shareable repair board (Convex reactive)
└── worker/
    ├── requirements.txt       # fastapi, uvicorn, luxor-ai, pydantic
    └── verify.py              # Isolated Luxor Sandbox verification endpoint
```

### `.env.example`

```bash
# Convex
CONVEX_DEPLOYMENT=
NEXT_PUBLIC_CONVEX_URL=

# Nebius Token Factory (OpenAI-compatible)
NEBIUS_API_KEY=
NEBIUS_BASE_URL=https://api.tokenfactory.nebius.com/v1/
NEBIUS_MODEL=

# Linq (Merry Shipmas Sandbox)
LINQ_API_V3_API_KEY=
LINQ_PHONE_NUMBER=
LINQ_WEBHOOK_SECRET=

# Luxor Sandbox Worker
LUXOR_API_KEY=
LUXORAI_API_KEY=
LUXOR_WORKER_URL=

# Build Break Partner (Firecrawl)
FIRECRAWL_API_KEY=

# Optional: Burn The Chat $1.5K Bonus
MONID_API_KEY=

# App
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> **Secret placement:** keep `.env.local` (ignored) for local/Next.js values, set backend secrets in the Convex deployment with `npx convex env set <NAME> <value>`, and export MCP-needed variables (`FIRECRAWL_API_KEY`) in the shell before launching `opencode` because `opencode.jsonc` uses `{env:NAME}` substitution. The repo-root `.env.example` is the canonical name list.

---

## 5. Convex Schema (`convex/schema.ts`)

```ts
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  sessions: defineTable({
    slug: v.string(),
    source: v.union(v.literal("web"), v.literal("linq")),
    linqThreadId: v.optional(v.string()),
    title: v.string(),
    safetyLevel: v.union(
      v.literal("safe"),
      v.literal("caution"),
      v.literal("call_pro")
    ),
    status: v.union(
      v.literal("diagnosing"),
      v.literal("repairing"),
      v.literal("resolved")
    ),
    currentStepIndex: v.number(),
    toolsChecked: v.array(v.string()),
    openuiMarkup: v.string(),
    createdAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_linq_thread", ["linqThreadId"]),

  events: defineTable({
    sessionId: v.id("sessions"),
    role: v.union(v.literal("user"), v.literal("agent"), v.literal("luxor")),
    channel: v.union(v.literal("web"), v.literal("linq")),
    text: v.string(),
    luxorRunId: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_session", ["sessionId"]),
});
```

---

## 6. OpenUI Component Registry (5 Components)

Register these 5 components cleanly in `src/components/openui/registry.ts` so Nebius never falls back to long paragraphs:

1. **`SafetyBanner({ level, message })`**
   - `level`: `"safe" | "caution" | "call_pro"`
   - High-visibility top strip. If `call_pro` (mains voltage, gas leak, structural hazard), visually halt DIY steps and instruct contacting a licensed technician.
2. **`DiagnosticBranch({ question, yesLabel, noLabel })`**
   - Two large, thumb-friendly buttons (min height `48px` for mobile). Tapping either button appends a user `event` and invokes the next Nebius turn automatically.
3. **`ToolsChecklist({ items })`**
   - Array of tool/part strings with checkboxes bound to `sessions.toolsChecked` via a Convex mutation.
4. **`StepTimer({ title, durationSeconds, instruction })`**
   - Interactive inline countdown timer (Start / Pause / Reset) for steps like power-cycling a router or waiting for refrigerant pressure to settle.
5. **`VerifyReceipt({ label, value, sandboxId })`**
   - Compact monospace proof card showing a **Luxor Sandbox** computed value or extracted manual fact alongside its exact `sandbox_id` (plus a subtle label: `Verified in Luxor Sandbox`).

---

## 7. Luxor Sandbox Worker (`worker/verify.py`)

Exposes a single `POST /verify` endpoint (called by Convex actions) that executes a constrained Python verification script inside a fresh Luxor VM and returns the real `sandbox_id`:

```python
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from luxor_ai import Sandbox

app = FastAPI()

class VerifyRequest(BaseModel):
    code: str
    label: str

@app.post("/verify")
def verify(req: VerifyRequest) -> dict:
    if len(req.code) > 4000:
        raise HTTPException(status_code=400, detail="Verification script too long")
    with Sandbox.create(name="fixflow-verify", max_duration=60) as sb:
        result = sb.exec("python3", "-c", req.code)
        return {
            "label": req.label,
            "sandbox_id": sb.id,
            "exit_code": result.exit_code,
            "stdout": result.stdout_text[:2000],
            "stderr": result.stderr_text[:500],
        }
```

**Security constraint:** Only execute deterministic, LLM-generated scripts scoped to math, unit conversions, error-code table lookups, or parsing fetched public text. Never interpolate raw unescaped user text into shell commands.

---

## 8. Nebius System Prompt (`src/lib/prompts.ts`)

```text
You are FixFlow, a concise, safety-first interactive troubleshooting assistant.
NEVER respond with walls of text or markdown essays. Respond using OpenUI Lang
built exclusively from these components:
- SafetyBanner(level, message)          // level: "safe" | "caution" | "call_pro"
- DiagnosticBranch(question, yesLabel, noLabel)
- ToolsChecklist(items)
- StepTimer(title, durationSeconds, instruction)
- VerifyReceipt(label, value, sandboxId)

Rules:
1. Always emit SafetyBanner first. For mains electrical, gas, or structural hazards,
   set level="call_pro" and advise contacting a licensed professional immediately.
2. Ask AT MOST one DiagnosticBranch question per turn so the user can tap Yes/No.
3. If a Luxor Sandbox verification result is provided in context, include a
   VerifyReceipt showing the exact verified value and sandboxId. Never invent a sandboxId.
4. Keep every label short, plain-language, and readable on a phone screen.
```

---

## 9. Ordered Build Phases (Run from Repo Root with `opencode`)

1. **Phase 1 — Scaffold & Core UI**
   - Skills are already installed project-locally (see Section 11). Scaffold OpenUI + Next.js in this repo.
   - Install `convex` and configure `convex/schema.ts` + `convex/sessions.ts`.
   - Build the 5 OpenUI components and verify `/` creates a session and navigates to `/s/[slug]`.
2. **Phase 2 — Nebius Streaming & Firecrawl Partner**
   - Implement `convex/actions.ts` calling Nebius Token Factory with `NEBIUS_BASE_URL` and `src/lib/prompts.ts`.
   - Add optional URL detection: if the user pastes a manual/support URL, scrape it via **Firecrawl** before passing context to Nebius.
   - Verify clicking `DiagnosticBranch` buttons advances the session cleanly in real time.
3. **Phase 3 — Luxor Sandbox Verification**
   - Deploy or run `worker/verify.py` (with `LUXOR_API_KEY`; legacy `LUXORAI_API_KEY` alias accepted; `luxor-ai` Python SDK on this Intel Mac).
   - Trigger `/verify` for numeric/spec/error-code checks and render `VerifyReceipt` with the real `sandbox_id`.
   - Confirm a real `luxor` event is persisted in Convex `events`.
4. **Phase 4 — Linq SMS / iMessage Sync**
   - Implement `POST /webhooks/linq` in `convex/http.ts` with signature check and thread lookup (`by_linq_thread`).
   - Send outbound concise reply + live `NEXT_PUBLIC_APP_URL/s/<slug>` link via `src/lib/linq.ts`.
   - Verify replying `YES` / `NO` over SMS updates the open browser board live.
5. **Phase 5 — Build Break & Submission Readiness**
   - Use the installed `convex-hackathon-skill` (`.agents/skills/convex-hackathon-skill`) to create and maintain `hackathon.md` at repo root from repository evidence.
   - Add a clean `README.md` with setup instructions, architecture diagram, and disclosed third-party tools.
   - Deploy publicly, verify zero secrets committed, and test with 2–3 real outside users before **Mon, Dec 21 · 14:59 WIB** (re-verified Dec 21, 2026 · 09:55 WIB against official rules; Merry Shipmas was extended from Dec 20).

---

## 10. Copy-Paste Kickoff Prompt for `opencode`

```text
Read fixflow_briefing.md completely and build Phase 1 and Phase 2 of FixFlow first.
Confirm the exact OpenUI package versions and exports installed in this repo before
writing registry.ts. Use Convex for sessions/events persistence, Nebius Token Factory
(OpenAI-compatible API) for OpenUI Lang generation, and Firecrawl when a user pastes a
URL. Never commit secrets or .env files; keep local values in .env.local and Convex
backend secrets in the Convex deployment env. Verify the app builds cleanly. After
Phase 1–2 pass, stop and summarize what I need to add before Phase 3 (Luxor Sandbox)
and Phase 4 (Linq webhook).
```

---

## 11. Local Environment Setup Status (Dec 21, 2026)

**Phases 1–4 are implemented test-first and passing offline.** Live smoke tests and public deployment remain gated on credentials, Convex deployment linking, and user verification.

- **Git:** repo initialized on `main` (no commit yet). `.gitignore` excludes `.env*` except `.env.example`, plus Next.js, Convex local state, and Python worker artifacts.
- **Phase 1 delivered (test-first):**
  - Next.js 16 + React 19 + TypeScript scaffold; Vitest projects for UI (`jsdom`), Convex (`convex-test` + `@edge-runtime/vm`), and Node security checks.
  - `convex/schema.ts` (`sessions`, `events`, `by_slug`, `by_linq_thread`, `by_session`) and `convex/sessions.ts` (`create`, `getBySlug`, `getByThread`, `toggleTool`, `appendEvent`). `convex/_generated/*` is checked in as a local stand-in until `npx convex dev` regenerates it.
  - Five OpenUI components registered in `src/components/openui/registry.ts`: `SafetyBanner`, `DiagnosticBranch`, `ToolsChecklist`, `StepTimer`, `VerifyReceipt`, wrapped by the `Board` root container. `RepairBoard` adds error fallback and waiting states.
  - Landing page (`/`) creates a web session and navigates to `/s/<slug>`; `/s/[slug]` renders the live board, tool toggles, branch events, and history. Pages show a setup notice when `NEXT_PUBLIC_CONVEX_URL` is absent.
  - Offline tests: `npm test` → 5 files, 20 tests passing. `npm run typecheck`, `npm run lint`, and `npm run build` pass.
- **Phase 2 delivered (test-first):**
  - `src/lib/url.ts` detects the first http(s) manual URL; `src/lib/firecrawl.ts` calls Firecrawl v2 `/scrape` with markdown output and truncation; `src/lib/nebius.ts` streams OpenAI-compatible SSE chat completions from `NEBIUS_BASE_URL` / `NEBIUS_MODEL`; `src/lib/prompts.ts` enforces the five components, `Board` root, safety levels, one branch per turn, and no invented `sandboxId`; `src/lib/orchestrator.ts` handles safety gating, manual context, OpenUI normalization/validation, and fallback boards.
  - `convex/actions.ts` adds `startDiagnosis` and `submitBranch`; both persist `isGenerating`, append events, and update boards/step index. `call_pro` hazards short-circuit to a `SafetyBanner("call_pro", …)` board without calling Firecrawl or Nebius.
  - Landing page starts diagnosis after session creation; the session board submits branch answers via `submitBranch` and shows an updating status.
  - Phase 2 tests added first (`tests/phase2-url.test.ts`, `tests/phase2-adapters.test.ts`, `tests/phase2-orchestrator.test.ts`, `convex/actions.test.ts`) with mocked `fetch`; full suite now 9 files, 43 tests passing. `npm run typecheck`, `npm run lint`, and `npm run build` pass.
- **Phase 3 delivered (test-first):**
  - `worker/verify.py` exposes FastAPI `POST /verify` (plus `/health`), validates script/label sizes (400 on >4000 chars or empty), requires `LUXOR_API_KEY` (or legacy `LUXORAI_API_KEY`; 503 if absent), runs `sb.exec("python3", "-c", code)` inside `Sandbox.create(name="fixflow-verify", max_duration=60, api_key=...)`, returns the real `sandbox_id` with truncated stdout (2000) / stderr (500), and maps sandbox failures to 502.
  - `worker/tests/test_verify.py` uses a fake Sandbox via `create_app(sandbox_factory=...)`; `uv run --project worker pytest worker/tests` passes 6 tests.
  - `src/lib/luxor.ts`: `createLuxorVerifier` posts `{label, code}` to `LUXOR_WORKER_URL/verify`, maps the receipt, and rejects missing URL/non-ok/non-zero exit/empty output. `needsSandboxVerification`/`buildVerificationRequest` deterministically handle `volts × amps` loads and error-code lookups (e.g. `E4`) with only parsed numeric/identifier values interpolated into scripts.
  - `convex/actions.ts` calls Luxor only when `LUXOR_WORKER_URL` is configured and the symptom needs verification (and never for `call_pro`), persists a `luxor` event with `luxorRunId = sandbox_id`, passes verification context to Nebius, and `orchestrator.ts` injects `VerifyReceipt(label, value, sandboxId)` when the model omits it. Worker failure is non-blocking (no receipt, diagnosis continues).
  - Phase 3 tests added first (`tests/phase3-luxor.test.ts`, `convex/phase3.test.ts`, `worker/tests/test_verify.py`) with mocked fetch/Sandbox.
- **Phase 4 delivered (test-first):**
  - `src/lib/linq.ts` uses `standardwebhooks` for Standard Webhooks signature verification, parses V2 (`2026-02-03`) and legacy V1 `message.received` payloads, detects opt-out intent, builds concise replies with the `/s/<slug>` link, and sends via the Linq partner endpoint `POST /v3/messages` with Bearer auth and `Idempotency-Key`.
  - `convex/schema.ts` adds `linqWebhookEvents` with `by_event_id`; `convex/sessions.ts` adds `claimWebhookEvent` for dedupe.
  - `convex/http.ts` serves `POST /webhooks/linq`: rejects invalid signatures (401), ignores outbound echoes/groups/non-message events, dedupes by event id, creates Linq sessions by thread id and runs `startDiagnosis`, maps `YES`/`NO` replies on existing threads to `submitBranch` (using labels from the current board), appends other inbound text as events, and sends the reply link. Live board updates flow through Convex reactivity.
  - Phase 4 tests added first (`tests/phase4-linq.test.ts`, `convex/linq-webhook.test.ts`) with signed payloads and mocked fetch; full Vitest suite now 13 files, 66 tests passing. `npm run test:worker` passes 6 tests; `npm run typecheck`, `npm run lint`, and `npm run build` pass.
  - `standardwebhooks` was added as a direct dependency (already present transitively via `@linqapp/sdk`).
- **Project OpenCode config:** `opencode.jsonc` uses OpenCode V2 `mcp.servers` (global config untouched):
  - `firecrawl` — local stdio `npx -y firecrawl-mcp@latest`, expects `FIRECRAWL_API_KEY` in the shell environment. Connected, but keyless scraping failed from the current IP (`403` VPN/proxy check), so an API key is required.
  - `luxor-docs` — remote `https://luxor.ai/mcp`, connected and smoke-tested. Docs-only; does not execute sandboxes.
  - `linq` — local stdio `npx -y @linqapp/sdk-mcp@latest`, **disabled** until Phase 4 and a verified test recipient exist (`execute` can send real messages).
  - `convex` — local stdio `npx -y convex@latest mcp start --disable-tools envGet,envSet,envRemove,envList`, **disabled** until a Convex dev deployment is linked.
- **Installed project skills:**
  - `.agents/skills/`: `openui`, `convex`, `convex-design`, `convex-env`, `convex-docs`, `firecrawl-build`, `firecrawl-build-scrape`, `linq-build`, `linq-best-practices`, `linq-quickstart`, `convex-hackathon-skill`.
  - `.opencode/skills/`: `luxor-agent-cloud-onboarding`, `luxor-agent-cloud-docs`.
- **Tooling verified:**
  - `@linqapp/cli` `2.8.1` installed globally and authenticated (Free tier, Shared line). No test recipient configured yet; do not send real messages until Phase 4 is approved.
  - `luxor-ai` Python SDK `1.12.3` verified with Python `3.10.20`; `Sandbox.create(..., max_duration=60)` and `sb.id` exist. The Luxor CLI installer supports only `linux/amd64` and `darwin/arm64`, so this Intel macOS (`x86_64`) machine must use the Python SDK or a remote worker.
  - Convex CLI available via `npx convex@latest` (`1.52.0`); logged in, but **no deployment linked yet** (`CONVEX_DEPLOYMENT` / `NEXT_PUBLIC_CONVEX_URL` absent). Running `npx convex codegen` currently fails without a deployment; `_generated` was hand-written to match the schema and should be regenerated after linking.
  - Firecrawl CLI available via `npx firecrawl-cli@latest`; API key pending.
  - `nexus` is not installed; per user decision, coding sessions run directly with `opencode`.
- **User actions needed before live smoke tests / deployment:**
  - Rename the existing untracked `.env local` (space in filename) to `.env.local` so Next.js and Convex can load it; do not commit it. Consider rotating the Firecrawl key that was previously written literally to `opencode.jsonc`.
  - Convex: run `npx convex dev` from the repo root to create/link a dev deployment and regenerate `convex/_generated/*`; then set backend secrets with `npx convex env set NAME value` (`NEBIUS_API_KEY`, `NEBIUS_MODEL`, `NEBIUS_BASE_URL`, `FIRECRAWL_API_KEY`, `LUXOR_WORKER_URL`, `LINQ_API_V3_API_KEY`, `LINQ_WEBHOOK_SECRET`, `NEXT_PUBLIC_APP_URL`). The hand-written `convex/_generated/*` now includes `actions` and should be replaced by real codegen.
  - Nebius: `NEBIUS_API_KEY`, `NEBIUS_MODEL` from Token Factory.
  - Firecrawl: `FIRECRAWL_API_KEY` from signup/dashboard.
  - Luxor: `LUXOR_API_KEY` from the Luxor dashboard (browser sign-in/account required; legacy `LUXORAI_API_KEY` accepted by the worker). Run the worker with `uv run --project worker uvicorn --app-dir worker verify:app --port 8787`, expose it (or deploy it), and set `LUXOR_WORKER_URL` in Convex.
  - Linq: `LINQ_API_V3_API_KEY`, sandbox line / `LINQ_PHONE_NUMBER`, `LINQ_WEBHOOK_SECRET`, and a verified test recipient. Register the public HTTPS webhook URL `https://<convex-site>/webhooks/linq` (Linq CLI `linq webhooks listen --forward-to ...` for local dev; the endpoint lives on the Convex deployment, not Next.js).
  - Before any real Linq send: confirm the test recipient and that the sandbox/shared line recipient has messaged first (Free/Shared requires inbound-first).
