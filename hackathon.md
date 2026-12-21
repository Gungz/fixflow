# Hackathon log

- **Project:** FixFlow
- **Event:** Build Break
- **What it does:** FixFlow turns a plain-language repair symptom into a live, one-tap OpenUI diagnostic board with safety gating, yes/no branches, persistent tools, verified manual sources, and transcript-verified video guides, shareable by link or SMS.
- **Live app:** https://fixflow-teal.vercel.app
- **Repo:** https://github.com/Gungz/fixflow
- **Frontend:** Vercel
- **Convex deployment:** https://glad-malamute-408.ap-southeast-2.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl
- **Convex features:** schema, tables, indexes, queries, mutations, actions, HTTP actions, realtime queries
- **Auth:** none
- **AI models:** zai-org/GLM-5.3-Flash (Nebius Token Factory)
- **Started:** 2026-12-21T04:50:02Z
- **Last updated:** 2026-12-21T11:32:48Z

## Partner evidence

- **Convex:** schema, realtime queries, mutations, actions, and signed SMS webhook HTTP endpoint (`convex/schema.ts`, `convex/sessions.ts`, `convex/actions.ts`, `convex/http.ts`, `src/app/s/[slug]/page.tsx`)
- **Firecrawl:** searches and scrapes repair manuals through the v2 API (`src/lib/firecrawl.ts`, `convex/actions.ts`)

## Log

### 2026-12-21 - ad243c2
Shipped the FixFlow web app: a Next.js + OpenUI diagnostic board with a safety gate, yes/no diagnostic branches, persistent tools checklist, step timer, and sandbox verification receipt, backed by Convex sessions and events. Added Firecrawl manual scraping, Nebius Token Factory board generation, a signed Linq SMS webhook, and a FastAPI worker that runs verification in an isolated Luxor sandbox (`src/app/`, `src/components/openui/`, `src/lib/`, `convex/`, `worker/`). Convex features: schema, tables, indexes, queries, mutations, actions, HTTP actions, realtime queries.

### 2026-12-21 - 4c4defd
Added per-step provenance and embedded video guides: step cards show a scraped source chip, FixFlow verification, or AI guidance; safety banners cite safety rules; receipts show the sandbox id. Added `VideoGuide` with privacy-enhanced YouTube/Vimeo/direct video embeds, curated symptom matching, manual-link extraction, and stripping of invented model URLs; persisted source metadata in Convex (`src/lib/sources.ts`, `src/lib/videos.ts`, `src/components/openui/SourceFooter.tsx`, `src/components/openui/VideoGuide.tsx`, `convex/schema.ts`, `convex/sessions.ts`). Convex features: schema, mutations, actions.

### 2026-12-21 - c3d44c1
Made repair-source discovery dynamic and expanded verification: Firecrawl `/v2/search` finds candidate manuals, the orchestrator ranks them, and `/v2/scrape` fetches the first source whose text contains the error code, with the matched excerpt persisted and shown on the board. Removed hardcoded error-code meanings and citations; verification now uses the fetched manual text or a generic AI planner before running in the sandbox. Added optional Monid YouTube search + transcript verification for `VideoGuide` and TinyFish source-search/fetch fallback; branch buttons lock and show `Updating repair board…` while the next board generates. Deployed the Next.js frontend to Vercel and moved Luxor sandbox verification into a Convex Node action using `@luxorai/sandbox`, so the live app needs no worker tunnel (`convex/luxorNode.ts`, `convex/actions.ts`, `src/lib/firecrawl.ts`, `src/lib/orchestrator.ts`, `src/lib/verification.ts`, `src/lib/luxor.ts`, `src/lib/monid.ts`, `src/components/openui/DiagnosticBranch.tsx`, `convex/schema.ts`, `.vercelignore`). Convex features: schema, mutations, actions.

### 2026-12-21 - 190fe5c
Fixed the Monid transcript request to match the live API schema (`video` field) and verified the live flow end to end: free YouTube search plus transcript verification now embeds a `Transcript verified via Monid` `VideoGuide` beside the Firecrawl source and real Luxor receipt on the live board. Added transcript-schema coverage in the offline Monid tests and updated smoke/docs (`src/lib/monid.ts`, `scripts/smoke.mjs`, `tests/phase7-monid.test.ts`, `README.md`). Convex features: schema, mutations, actions.

### 2026-12-21 - 09884c4
Made the OpenUI board layout deterministic: components are canonicalized to `SafetyBanner → DiagnosticBranch → ToolsChecklist → StepTimer → VerifyReceipt → VideoGuide` both when a turn is saved and at render time, with duplicate component types removed and the prompt updated to request that order. Follow-up branch turns now reuse the previously verified video instead of reverting to a curated or missing one. Verified live: the fresh E4 board shows safety, branch, tools, timer, receipt, then video, and tapping a branch keeps the Monid-verified video unchanged (`src/lib/board.ts`, `src/lib/orchestrator.ts`, `src/lib/prompts.ts`, `convex/actions.ts`, `src/components/openui/RepairBoard.tsx`, `tests/phase2-orchestrator.test.ts`, `tests/phase7-monid.test.ts`). Convex features: schema, mutations, actions.
