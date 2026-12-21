# FixFlow — Live Demo Script & Runbook

> **Prepared:** Mon Dec 21, 2026 · 11:22 WIB
> **Status:** Offline tests pass (13 files / 69 tests + 7 worker tests). All live smoke tests passed on this setup.
> **Do not commit `.env.local` or paste API keys into the demo, docs, or chat.**

---

## 1. Deadlines (as of 11:22 WIB)

| Hackathon | Deadline | Time left | Viability / notes |
| :--- | :--- | :--- | :--- |
| **Fireworks Ultra-Fast Buildathon** (Fireworks Nexus) | **Mon, Dec 21 · 11:59 WIB** | **~37 min** | **Closest deadline.** Requires Fireworks **Nexus** usage proof: public repo, 180-char overview, human-narrated demo video, and 2 redacted Nexus screenshots (`Analytics → Usage` and `Savings`). Nexus was skipped earlier per your decision, so do **not** fabricate Nexus usage. |
| **Merry Shipmas** (NERDCONF) | **Mon, Dec 21 · 14:59 WIB** | **~3 h 37 m** | Live public URL, fresh repo, 2/2/1 peer feedback, 1+ real outside user, Linq + Nebius + Luxor Sandbox. |
| **Burn The Chat** (OpenUI) | **Mon, Dec 21 · 14:59 WIB** | **~3 h 37 m** | ~1 min demo video, public X/LinkedIn post tagging `@openuidev`. Optional Monid for $1.5K bonus. |
| **Build Break** (Convex, W1) | **Mon, Dec 21 · 14:59 WIB** | **~3 h 37 m** | Convex + partner (Firecrawl), public repo, live URL, `hackathon.md` at repo root. W2–W5 continue through Jan 15, 2027. |

**Recommendation:** Treat Fireworks/Nexus as out unless you already have real Nexus usage to screenshot. Focus the next ~3.5 hours on the **14:59 WIB** submissions (Merry Shipmas + Burn The Chat + Build Break W1), which share the same FixFlow demo.

---

## 2. Current live setup (keep these running)

| Piece | URL / value | Notes |
| :--- | :--- | :--- |
| Next.js app (local) | `http://localhost:3000` | `next dev` is running |
| Next.js app (public tunnel) | `https://soil-shame-exam-factor.trycloudflare.com` | Set as Convex `NEXT_PUBLIC_APP_URL`; use this for phone/Linq links |
| Luxor worker (local) | `http://localhost:8787` | `/health` returns `{"ok":true}` |
| Luxor worker (public tunnel) | `https://finishing-modification-overhead-greetings.trycloudflare.com` | Set as Convex `LUXOR_WORKER_URL`; required because Convex cloud cannot call localhost |
| Convex dev deployment | `glad-malamute-408` | `npx convex dev` is running |
| Convex site URL | `https://glad-malamute-408.ap-southeast-2.convex.site` | Linq webhook endpoint: `/webhooks/linq` |
| Linq number | `+12055030508` | Shared/Free line — the test phone must message the line first before replies work |
| Linq webhook | 1 active subscription | Verified via `linq webhooks list` / `linq doctor` |

### Verified smoke results

- `npm run smoke:worker` — worker health OK.
- `npm run smoke:worker -- --verify` — real Luxor sandbox ran: `stdout=24`, `sandbox_id=01a296d2-594d-7aa8-892d-5b9d3be52107`.
- `npm run smoke:web` — app + Convex reachable.
- `npm run smoke:web -- --live --branch` — Nebius diagnosis + branch answer generated; board reachable.
- `npm run smoke:safety` — gas smell triggered `call_pro` with no Luxor call.
- `npm run smoke:luxor` — E4 diagnosis + real Luxor receipt persisted: `sandbox_id=01a296d4-3ae8-7529-b2be-10ab422b825e`.
- `npm run smoke:firecrawl -- --url "https://example.com" --diagnose` — Firecrawl scrape + URL diagnosis OK.
- `npm run smoke:linq` — env preflight OK; unsigned webhook returns `401`.
- **No real SMS was sent by the smoke tests.** SMS remains a manual step.

### Ready-made backup boards

Use these if live generation is slow during recording:

- **Luxor E4 demo (best hero board):**
  - `https://soil-shame-exam-factor.trycloudflare.com/s/daikin-ac-blinking-e4-5ovf`
  - Local: `http://localhost:3000/s/daikin-ac-blinking-e4-5ovf`
- **Lamp branch demo:**
  - `https://soil-shame-exam-factor.trycloudflare.com/s/my-lamp-flickers-when-i-switch-it-on-3z3z`
- **Safety gate demo:**
  - `https://soil-shame-exam-factor.trycloudflare.com/s/i-smell-gas-near-the-stove-530u`
- **Firecrawl URL demo:**
  - `https://soil-shame-exam-factor.trycloudflare.com/s/check-this-manual-https-example-com-478t`

> **Tunnels are temporary.** Do not stop/restart the `cloudflared` processes before recording. `next.config.ts` now allows `*.trycloudflare.com` in `allowedDevOrigins` so the dev server hydrates through the tunnel. If a tunnel restarts, update Convex:
> ```bash
> npx convex env set LUXOR_WORKER_URL 'https://<new-worker-tunnel>'
> npx convex env set NEXT_PUBLIC_APP_URL 'https://<new-app-tunnel>'
> ```
> The Next.js app itself only needs `NEXT_PUBLIC_CONVEX_URL`; the Linq reply link uses Convex's `NEXT_PUBLIC_APP_URL`.

---

## 3. Pre-demo checklist (5 minutes before recording)

1. Confirm services are still alive:
   ```bash
   curl -s http://localhost:8787/health
   curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/
   curl -s -o /dev/null -w '%{http_code}\n' https://soil-shame-exam-factor.trycloudflare.com/
   ```
2. Optional no-cost preflight:
   ```bash
   npm run smoke:worker
   npm run smoke:web
   npm run smoke:linq
   ```
3. Open browser tabs:
   - **Tab 1:** `https://soil-shame-exam-factor.trycloudflare.com` (landing page for the live demo).
   - **Tab 2:** E4 backup board (above).
   - **Tab 3:** Safety gate backup board (above).
   - **Tab 4 (optional):** Convex dashboard for `glad-malamute-408` to show live `sessions`/`events` rows.
4. Prepare phone:
   - Open Messages/SMS to **`+12055030508`**.
   - Make sure this phone has messaged the line before (Shared-line requirement).
   - Have the public app tunnel link ready to open.
5. Recording setup:
   - Use a **human voice** — no AI voiceover (Fireworks explicitly forbids it; good practice for all tracks).
   - Record at 1080p if possible; keep the demo to ~1–2 minutes (Burn The Chat asks for ~1 min).
   - Close notifications / sensitive tabs. Do **not** show `.env.local`, terminal secrets, API keys, or Convex env values.
6. Clean up stale test boards? Optional; the prebuilt backup boards above are intentional and safe to show.

---

## 4. Main demo flow — Web + OpenUI + Luxor + Firecrawl (~90 seconds)

### Step 1 — Open the landing page
Open `https://soil-shame-exam-factor.trycloudflare.com`.

Say:
> “FixFlow turns a messy repair problem into a live, one-tap diagnostic board instead of a wall of text.”

### Step 2 — Run the hero Luxor demo
In the symptom field, type:

```text
Daikin AC blinking E4
```

Click the diagnose/submit button.

What to point out once the board loads:
- **SafetyBanner** (`caution`) — tells the user not to open the outdoor unit because of high voltage/refrigerant.
- **VerifyReceipt** — shows the real Luxor Sandbox result (`E4: outdoor unit fault`) and a real `sandbox_id`.
- **ToolsChecklist** — tap one or two checkboxes.
- **StepTimer** — 5-minute breaker reset timer.
- **DiagnosticBranch** — yes/no question after the reset.

### Step 3 — Show interactivity + persistence
1. Tap a tool checkbox.
2. Reload the page — the checked tool persists (Convex real-time state).
3. Tap **Yes** or **No** on the diagnostic branch — a new board is generated for the same session.
4. Point out the shareable URL: `/s/<slug>`.
5. Open that same URL in a second tab/incognito window — the board and history are shared live without login.

### Step 4 — Show the safety gate
Open a new diagnosis with:

```text
I smell gas near the stove
```

Point out:
- Immediate **`call_pro` SafetyBanner** (“Stop — call a licensed technician”).
- **No DIY DiagnosticBranch steps** and **no Luxor call** — the hazard short-circuits before any model/tool spend.

### Step 5 — Show Firecrawl manual context (optional, ~20 seconds)
Open a new diagnosis with a URL, for example:

```text
Check this manual https://example.com
```

Point out that FixFlow detects the URL, scrapes it with **Firecrawl**, and passes the markdown into the diagnosis prompt. For a stronger demo, replace `https://example.com` with a real appliance manual/support page URL if you have one ready.

---

## 5. SMS / Linq flow (~45–60 seconds, manual)

> Only do this if the phone is ready and the Shared line has been warmed up.

1. From the test phone, text the Linq number **`+12055030508`**:
   ```text
   My lamp flickers when I switch it on
   ```
   (or `Daikin AC blinking E4` for the hero flow).
2. Show the incoming SMS reply containing the FixFlow link.
3. Open the link on the phone — it points at the public app tunnel `/s/<slug>`.
4. Tap a branch button on the phone; show the same board updating on the desktop browser.
5. Reply `YES` or `NO` by SMS; show the board advance on the web UI.

If SMS does not arrive:
- Confirm `linq webhooks list` still shows the active subscription.
- Confirm the phone has messaged the line before (Shared-line rule).
- Confirm Convex `LINQ_WEBHOOK_SECRET` matches the active subscription secret.
- Fall back to the web demo; do not burn recording time debugging live SMS.

---

## 6. Suggested narration (human voice, ~45–60 seconds)

> “FixFlow is an interactive repair copilot for people standing in front of something broken.
> Instead of dumping a wall of text, you text or type a symptom — like ‘Daikin AC blinking E4’ — and FixFlow generates a live OpenUI diagnostic board: a safety banner, a tools checklist, a timer, and one-tap yes/no branches.
> Under the hood, Convex stores the session in real time, Nebius generates the board, Firecrawl pulls in manual pages when you paste a URL, and Luxor Sandbox actually runs the verification so you get a real receipt and sandbox ID instead of a guessed answer.
> If the problem is dangerous — like a gas smell — FixFlow stops immediately with a call-a-professional safety gate.
> Every session has a shareable link, so you can hand it to a friend or technician and keep going together.”

---

## 7. Backup plan if live generation fails mid-recording

1. Switch to the prebuilt E4 board:
   `https://soil-shame-exam-factor.trycloudflare.com/s/daikin-ac-blinking-e4-5ovf`
2. Use the prebuilt lamp branch board:
   `https://soil-shame-exam-factor.trycloudflare.com/s/my-lamp-flickers-when-i-switch-it-on-3z3z`
3. Use the prebuilt safety board:
   `https://soil-shame-exam-factor.trycloudflare.com/s/i-smell-gas-near-the-stove-530u`
4. If a live call returns the fallback board, just say “the live model is rate-limited right now — here’s a real persisted session from earlier” and open the backup board. Do not claim a fallback board was freshly generated.

Quick recovery commands if a service dies:

```bash
# Next.js
npm run dev

# Worker (from repo root)
uv run --project worker uvicorn --app-dir worker verify:app --port 8787
# or:
cd worker && uv run uvicorn verify:app --port 8787

# Public tunnels
cloudflared tunnel --url http://localhost:8787
cloudflared tunnel --url http://localhost:3000
```

If a tunnel URL changes, update Convex env vars (see Section 2) and re-run `npm run smoke:web` + `npm run smoke:worker`.

---

## 8. Submission checklist by deadline

### Before 14:59 WIB (Merry Shipmas / Burn The Chat / Build Break W1)

- [ ] Record and upload the demo video (human narration).
- [ ] Make the GitHub repo public; confirm `.env.local` is not committed and no secrets are in git history.
- [ ] Add a live public URL to README/submission (for the demo window, the tunnel works; a stable deploy is safer).
- [ ] Burn The Chat: publish a public X or LinkedIn post tagging **`@openuidev`**.
- [ ] Merry Shipmas: collect 2/2/1 peer feedback and 1+ real outside-user test.
- [ ] Build Break: create **`hackathon.md`** at repo root documenting Convex + Firecrawl usage and the build.
- [ ] Double-check `npm test`, `npm run test:worker`, `npm run typecheck`, `npm run lint`, `npm run build`.
- [ ] Do **not** claim Fireworks Nexus usage unless you have genuine Nexus screenshots (`Analytics → Usage` and `Savings`).

### Fireworks (only if genuine Nexus proof exists)

- [ ] Public GitHub repo.
- [ ] 180-character project overview.
- [ ] Human-narrated demo video (no AI voiceover).
- [ ] 2 redacted Nexus screenshots with Nexus Account ID visible: `Analytics → Usage` and `Savings`.
- [ ] Submit before **11:59 WIB**.
