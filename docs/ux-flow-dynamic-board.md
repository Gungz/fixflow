# FixFlow UX Flow — Question Guidance + Dynamic Step Video

**Status:** Implemented. Deterministic Playwright coverage lives in `e2e/guided-board.spec.ts` (`npm run test:e2e`); opt-in live smoke is `npm run test:e2e:live`. Free-text steering (web + iMessage/Linq) is implemented in `DiagnosticBranch`, `submitReply`, and the Linq webhook. Transcript-backed Luxor verification is implemented in `resolveStepVideo` / `resolveStepVerification`.
**Skills applied:** `openui` (component-library + openui-lang contracts), `web-design-guidelines` (accessibility, focus, async states, content handling, copy).

## 1. Problem

Today the board asks a question, but does not tell the user **what to check** to answer it. The video guide is also not tied to the question, and it does not change after a branch answer.

### What the live flow does today (E2E baseline)

Playwright run against `https://fixflow-teal.vercel.app` at a 390×844 mobile viewport, creating a fresh lamp session:

- **Initial board**
  - Question: “Does the lamp flicker when plugged into a different outlet?”
  - No “how to check” instruction — only the question and `Yes` / `No` buttons.
  - Video: “How to Fix Flickering Lights in Your House | Ask This Old House” (Monid transcript-verified, but generic to flickering lights — not tied to the outlet question).
- **After tapping `Yes`**
  - Busy state worked: buttons disabled, “Updating repair board…” shown.
  - Next question: “After firmly reseating the bulb, does the flicker stop?”
  - Video iframe stayed identical (`-qYonWEwPko`) — the same generic video persisted into the next step.

Code causes:
- `DiagnosticBranch` has no instruction prop.
- `convex/actions.ts` passes `existingVideo` into follow-up branch turns.
- `src/lib/orchestrator.ts` only discovers video on the first turn and reuses the existing video afterward.

## 2. Goals

1. Every question tells the user **how to check** before they answer.
2. The video guide clearly belongs to the **current question**.
3. After a branch answer, the next board gets a **new step video** based on the answer path — not the old video.
4. If no relevant video is verified, show **no stale/unrelated video**.
5. Keep the flow safe, accessible, and compatible with stored OpenUI markup.
6. Let the user steer with free text whenever a yes/no question does not fit — especially the fallback question `The AI guide failed. Is it better or worse now?` — on both the web board and iMessage.

## 3. Target flow

```mermaid
flowchart TD
  A[Landing: describe symptom] --> B[Generating board]
  B --> C[Board turn N]
  C --> D[SafetyBanner]
  D --> E[Question card:<br/>question + How to Check instruction + answer buttons]
  E --> F[Tools / Timer / Receipt if needed]
  F --> G[Video card for this question<br/>or pending skeleton]
  G --> H{User answers Yes/No<br/>or types free text}
  H --> I[Controls lock + 'Preparing next step…']
  I --> J{Safety escalation?}
  J -- yes --> K[SafetyBanner call_pro only<br/>no question, no video]
  J -- no --> L[Generate next question + instruction]
  L --> M[Resolve new step video from<br/>symptom + next question + answer path]
  M --> C
```

### Turn lifecycle

| State | User sees | Video slot |
| --- | --- | --- |
| Generating first board | Status: “Building your diagnostic board…” | — |
| Question ready | Safety banner, question card with **How to Check**, tools/timer/receipt, answer buttons | Step video for this question, or pending skeleton |
| Answering | Tapped button or Send locks; buttons, textarea, and Send disabled; status “Preparing next step…” | Existing video remains until board changes |
| Next board ready | New question + new **How to Check** instruction; focus moves to new question | New step video; previous video is gone |
| Video still resolving | Board already usable | Skeleton: “Finding videos for this question…” |
| No verified step video | Board remains complete and useful | Card omitted (no generic/stale fallback) |
| Safety stop | `call_pro` safety banner only | No video, no DIY question |
| Error | Inline `role="alert"` message with retry | Existing board stays visible |

## 4. Board anatomy

### Question card (`DiagnosticBranch`)

```text
┌─────────────────────────────────────────────┐
│ STEP QUESTION                               │
│ Does the lamp flicker when plugged into     │
│ a different outlet?                         │
│                                             │
│ HOW TO CHECK                                │
│ Plug a working lamp into the same outlet.   │
│ If it also flickers, the outlet is the      │
│ likely cause. Keep the lamp unplugged while │
│ moving it.                                  │
│                                             │
│ [ Yes — still flickers ]  [ No — steady ]   │
│ Choose the answer that matches what you see.│
│                                             │
│ Or Tell FixFlow What You See                │
│ ┌─────────────────────────────────────────┐ │
│ │ e.g. The fan spins now, but the air is  │ │
│ │ still warm.                             │ │
│ └─────────────────────────────────────────┘ │
│ Not sure which button fits? Describe what   │
│ changed or what you've tried.               │
│ [ Send to FixFlow ]                         │
│ Watch how to check this ↓                   │
└─────────────────────────────────────────────┘
```

Rules:
- `question` is an `<h2>` and the card’s accessible name.
- `instruction` is always visible for new boards, labeled **How to Check**, linked to the buttons with `aria-describedby`.
- `yesLabel` / `noLabel` should describe the observable outcome, not just “Yes” / “No” when possible.
- Helper line under buttons: “Choose the answer that matches what you see.”
- “Watch how to check this ↓” is a same-page anchor to the video card when a video exists.
- Free-text steering box appears on **every** `DiagnosticBranch` card, under the helper line and above the video link. Label: **Or Tell FixFlow What You See**; placeholder: `e.g. The fan spins now, but the air is still warm.`; helper: “Not sure which button fits? Describe what changed or what you’ve tried.”
- Textarea is 2 rows, `maxLength={600}`, `autoComplete="off"`, and submits with **Send to FixFlow**. Empty/whitespace submit shows an inline alert and does not call the backend.
- Submitting sends `{ sessionId, question, text }` to `api.actions.submitReply`; on success the input clears and focus moves to the new question heading. On failure the typed text is preserved and controls re-enable.
- Busy state: buttons, textarea, and Send disabled; spinner + `role="status"` text “Preparing next step…”.
- Error state: inline `role="alert"` “Couldn’t update the board. Try again.” with buttons, textarea, and Send re-enabled.
- `call_pro` safety boards have no `DiagnosticBranch`, so no steering box is shown.

### Video card (`VideoGuide`)

```text
┌─────────────────────────────────────────────┐
│ VIDEO FOR THIS QUESTION                     │
│ How to check if an outlet is causing        │
│ flickering lights                           │
│ For: “Does the lamp flicker when plugged    │
│ into a different outlet?” · Transcript      │
│ verified via Monid · This Old House         │
│                                             │
│ [ embedded video ]                          │
│ YouTube                         Open video ↗│
└─────────────────────────────────────────────┘
```

Rules:
- Kicker changes from “Video guide” to **Video for This Question** for a single video; when two verified videos exist, cards are stacked and numbered **Video 1 for This Question** / **Video 2 for This Question**.
- Note explains why it matches: `For: “<question>” · Transcript verified via Monid · <channel>`.
- Pending state (if background enrichment is used): one skeleton card with `role="status"` “Finding videos for this question…”.
- No verified step video: omit the cards entirely. Never show the previous step’s videos or an unrelated generic video.
- First card keeps the `#ff-step-video` anchor used by “Watch how to check this ↓”; a second card uses `#ff-step-video-2`.
- Keep the accessible new-tab hint on “Open video”.

### Canonical board order

Keep the existing order for compatibility with stored boards:

`SafetyBanner → DiagnosticBranch → ToolsChecklist → StepTimer → VerifyReceipt → VideoGuide`

The question card’s “Watch how to check this ↓” link bridges the gap to the video card without moving components. If user testing shows the video is missed, a later phase can move `VideoGuide` directly under `DiagnosticBranch`.

### Transcript-backed verification receipt (`VerifyReceipt`)

- Existing deterministic calculation/manual verification and the AI verification planner still run before board generation.
- After a step video resolves, `resolveStepVerification` runs in the background only when the step has a verified video transcript, a non-empty **How to Check** instruction, no existing `VerifyReceipt`, a non-`call_pro` safety level, and Luxor configured.
- The LLM compares **How to Check** against each verified video transcript in ranked order and returns JSON only:
  - `{ matches: true, label, summary, evidence: ["exact transcript quote", ...] }`
  - `{ matches: false }`
- Every evidence quote is validated against the transcript after whitespace/case normalization. Fabricated or paraphrased quotes are rejected.
- FixFlow deterministically builds the Python assertion script from the validated quotes and transcript window, then runs it through the same Luxor sandbox (or worker fallback). The receipt label/value shows the matched quote/summary plus the video URL and the real sandbox id.
- The receipt is persisted as a `luxor` event and patched into the board atomically; stale step results are ignored.
- Any failure (no transcript, no match, invalid quote, Luxor error) silently skips the receipt and leaves the board and videos usable.
- Provenance uses the latest `luxor` event so the receipt footer matches the current receipt.

### Board generation resilience and fallback diagnostics

- `runTurn()` tries the board model up to 2 times: if the first call throws or returns markup that fails `isLikelyValidBoard()` (missing `root = Board(...)` or `SafetyBanner(...)`), it retries once with a corrective message.
- `createNebiusClient().generateBoard()` falls back to a non-streaming request when the streamed response is empty or fails board validation.
- If both attempts fail, FixFlow renders `buildFallbackMarkup()` with explicit copy: `The AI guide failed. Is it better or worse now?` / `Tap an answer to retry the AI guide, or type what changed in your own words.`
- `completeTurn` persists `fallbackUsed` and `generationError` on the session and logs a warning; a later successful turn clears them.

## 5. Dynamic step video behavior

### Resolution per turn

1. Generate the board markup with the current question + instruction.
2. Extract the current branch question and instruction from the generated markup.
3. Build a step-aware query from, in priority order:
   - original symptom (up to 40 chars)
   - **How to Check instruction** (up to 96 chars, placed before the question)
   - current question (up to 48 chars)
   - previous answer / free-text steering (only if budget remains)
   - previous question (only if budget remains)
   - The query ends with the intent suffix `how to check`.
4. Search YouTube through Monid (up to 8 candidates), rank candidates, read up to 4 transcripts, and keep up to 2 verified videos.
   - Ranking weights **How to Check** token matches highest (+5), then question (+3), symptom (+2), and error-code matches (+12 / −4 on miss).
5. Require transcript relevance per candidate:
   - error code in symptom must appear in transcript
   - at least 2 meaningful **How to Check** tokens must appear when the instruction has 2+ tokens
   - meaningful question/instruction tokens must match the transcript (at least 2, or 1 if only one meaningful token)
   - symptom tokens also contribute
6. Inject each verified `VideoGuide` with note:
   `For: “<short question>” · Transcript verified via Monid · <channel>`
   - one video: 3-arg `VideoGuide(title, url, note)` and default kicker
   - two videos: numbered kickers and distinct anchors (`ff-step-video`, `ff-step-video-2`)
7. If nothing passes, inject no `VideoGuide`.

### Branch turns

- **Do not pass `existingVideo` into branch turns.**
- Every branch answer or free-text steer starts a new step-video lookup for the next question.
- Exclude **all** video URLs from the previous board so the next step gets fresh videos.
- If the next board has no question (e.g. resolution/receipt-only), omit step videos unless a final verified repair video is explicitly relevant.
- Safety `call_pro` boards skip video lookup entirely.

### Example: lamp flow

**Turn 1**
- Question: “Does the lamp flicker when plugged into a different outlet?”
- Instruction: “Plug a working lamp into the same outlet. If it also flickers, the outlet is the likely cause. Keep the lamp unplugged while moving it.”
- Video query: `My lamp flickers when I switch it on · Does the lamp flicker when plugged into a different outlet? · Plug a working lamp into another outlet and watch for 30 seconds. · how to check`
- Verified videos: up to 2 walkthroughs that mention checking another outlet/lamp.

**User taps `Yes — still flickers`**

**Turn 2**
- Question: “After firmly reseating the bulb, does the flicker stop?”
- Instruction: “Switch off the lamp, let the bulb cool, then reseat it firmly. Turn it back on and watch for 30 seconds.”
- Video query: `My lamp flickers when I switch it on · After firmly reseating the bulb, does the flicker stop? · Switch off the lamp, let the bulb cool, then reseat it firmly. · Yes: outlet test · how to check`
- Verified videos: up to 2 walkthroughs that mention reseating/replacing the bulb — **different URLs/titles from Turn 1**.

### Latency: recommended two-phase enrichment

To avoid making the user wait for Monid before seeing the next question:

1. Save the generated board immediately (question + instruction).
2. Render a video pending skeleton at the end of the board.
3. Run video lookup in a background Convex action; patch the session markup with the verified `VideoGuide` when ready.
4. If no video passes, clear pending state and remove the skeleton.

MVP alternative: keep lookup synchronous inside the turn and change busy copy to “Preparing next step…”. If we do this, the board appears later but the implementation is simpler. Recommended UX is two-phase enrichment.

### Rate limits and caching

- Monid free tier: 50/hour, 200/day shared across endpoints.
- One search per generated step (up to 8 candidates), max 4 transcript attempts, max 2 verified videos returned.
- Persist the resolved videos in the session board markup so reloads do not re-query.
- Do not search when the board is `call_pro` or has no `DiagnosticBranch`.

## 6. Component and data contract changes (design)

### OpenUI component library (backward compatible)

`DiagnosticBranch` adds an optional **last** positional prop:

```text
DiagnosticBranch(question, yesLabel, noLabel, instruction)
```

- `instruction` is optional in the schema with default empty string so stored 3-arg boards still render.
- `VideoGuide(title, url, note)` keeps its 3-arg form for single-video boards; optional `kicker` and `anchorId` props support numbered multi-video cards while stored boards still render.
- Update `buildFallbackMarkup()` to include an instruction so fallback boards also teach the user what to check.
- Update `FIXFLOW_SYSTEM_PROMPT`:
  - every `DiagnosticBranch` must include a short, safe, observable `instruction`
  - labels should state outcomes when natural
  - instruction must never tell the user to open mains/outdoor/gas equipment
  - no `DiagnosticBranch` on `call_pro`

### Orchestrator / video adapter

Replace `findVideoGuide(symptom)` with step-aware context:

```ts
type StepVideoContext = {
  symptom: string;
  question: string;
  instruction?: string;
  previousAnswer?: { question: string; answer: string };
  history: HistoryEvent[];
};

type StepVideoMatch = VideoGuideRef & { transcript: string };

findVideoGuides?: (context: StepVideoContext) => Promise<StepVideoMatch[]>;
```

- `extractBranch()` also returns `instruction`.
- `runTurn()` resolves videos **after** the new board question/instruction is known, not only on the first turn.
- `submitBranch` / `submitReply` pass the previous branch question/answer path and exclude all previous video URLs; they no longer pass `existingVideo`.
- `stripUnverifiedVideos` continues to prevent model-invented video URLs.
- `applyStepVideo` accepts a single video or an array and writes `stepVideoGuide` / `stepVideoGuide2`.
- `resolveStepVideo` keeps the transcript on each `StepVideoMatch`, saves the videos, then schedules `resolveStepVerification` with the verified transcripts.
- `planTranscriptVerificationRequest` validates the LLM's exact quotes against the transcript and builds the deterministic Luxor script; `completeStepVerification` patches the board and appends the `luxor` event only if the step is still current.

### Free-text steering (`submitReply`)

- `api.actions.submitReply({ sessionId, question?, text })` trims `text`, rejects empty or >600 chars, appends a `user` event on the session’s channel (`web` or `linq`), and runs the same follow-up turn as `submitBranch` (`runFollowUpTurn`).
- The next board advances the step, resets `videoStatus` to `pending` when a branch exists, and schedules a fresh `resolveStepVideo` lookup. The current branch question is passed as `previousQuestion` so the new video can use the steering text as the answer path.
- iMessage/Linq parity: in an existing Linq thread, an exact YES/NO (or matching branch label) still calls `submitBranch`; any other non-opt-out text calls `submitReply` and replies with the updated board link.
- No schema or OpenUI markup changes: `DiagnosticBranch` markup stays `DiagnosticBranch(question, yesLabel, noLabel, instruction)`; the text box is rendered by the component whenever `onReply` is available.

### Solved state and feedback

- Every `DiagnosticBranch` card renders an `Issue solved?` footer row with a 48px `Yes, mark as solved` button when `onSolved` is available.
- `api.sessions.markSolved` sets `status: "resolved"`, records `solvedAt`, cancels a pending step video, and appends a `user` event. Pending `completeTurn`, `completeStepVideo`, and `completeStepVerification` mutations ignore resolved sessions so background video/Luxor work cannot replace the solved state.
- The web board swaps to a deterministic `SolvedCard`: focused `Issue solved` heading, copy “You marked this as fixed. FixFlow stopped asking questions.”, optional `What helped most?` chips (`How to Check`, `Video`, `Verification`, `Other`), optional feedback textarea, `Send feedback` / `Skip`, `Start a new diagnosis`, and `Not fixed after all? Continue diagnosis`.
- `api.sessions.submitFeedback` validates chip values and the 600-char feedback limit, persists `feedbackHelpful` / `feedbackText` / `feedbackSubmittedAt`, and shows “Thanks — feedback saved.” `skipFeedback` records `feedbackSkippedAt`. `reopenSession` restores the previous board and status.
- iMessage/Linq parity: replying `SOLVED` marks the thread solved and replies with the completion copy plus “Reply 1 How to Check, 2 Video, 3 Verification, or type a note.” Replies in a solved thread record numbered chips or free-text feedback and reply “Thanks — feedback saved.”

### Session (only if two-phase enrichment is chosen)

Optional fields:
- `videoStatus?: "pending" | "ready" | "none"`
- `videoQuestion?: string` (to ignore stale background results if the user answers again quickly)

## 7. Accessibility and interaction requirements

- Question card uses `aria-labelledby` for the question heading and `aria-describedby` for the instruction + helper text.
- On branch answer completion, move keyboard focus to the new question heading (`tabIndex={-1}`) or announce “Next step ready: <question>” via a polite live region. Do not steal focus on initial page load.
- Busy state uses `aria-busy` + `role="status"` and disables branch buttons, the steering textarea, and Send.
- Steering textarea has a persistent label, helper text linked with `aria-describedby`, and preserves typed text on error.
- On successful free-text steering, move focus to the new question heading just like a branch answer.
- Video pending state uses `role="status"`; resolved video is not announced noisily.
- Keep 48px minimum touch targets and existing `:focus-visible` styling.
- Video iframe title includes the video title; direct video has `aria-label`; external links include “(opens in new tab)”.
- Honor `prefers-reduced-motion` for spinner/skeleton.
- Use Title Case headings/buttons: “How to Check”, “Video for This Question”, “Preparing Next Step…”, “Finding a Video for This Question…”.
- Long question/instruction/note text wraps with `overflow-wrap: anywhere` and `text-wrap: pretty`.

## 8. E2E test plan (Playwright)

Run against a deterministic local test stack (mocked Convex actions/LLM/Monid) for CI, plus optional live smoke.

1. **Question guidance is visible**
   - Submit a symptom; expect a question heading, a **How to Check** block with non-empty instruction, and outcome-specific answer buttons.
   - Assert buttons have `aria-describedby` referencing the instruction.
2. **Branch answer changes question and video**
   - Capture iframe `src` + video title on turn 1.
   - Tap an answer; assert both buttons disabled + “Preparing next step…” status while pending.
   - Wait for turn 2; assert new question text, new instruction text, and a different video URL/title.
   - Assert old iframe `src` is not present.
3. **No stale video fallback**
   - Mock step-video lookup returning `null` on turn 2.
   - Assert turn 2 still renders question + instruction, and no `VideoGuide` card/iframe from turn 1 remains.
4. **Video pending state** (if two-phase)
   - Assert question is visible before video resolves; pending skeleton/status visible; then skeleton disappears into either a video card or nothing.
5. **Safety stop**
   - Submit a hazard symptom; assert `call_pro` banner, no `DiagnosticBranch`, no instruction, no video lookup/card.
6. **Reload persistence**
   - After a branch answer, reload `/s/<slug>`; assert same question, instruction, and video remain; checked tools still persist.
7. **Keyboard + focus**
   - Tab to branch buttons, activate with Enter/Space; assert focus moves to the new question heading and busy status is announced.
8. **Branch failure recovery**
   - Force branch action failure; assert inline `role="alert"`, buttons re-enabled, previous question/video intact.
9. **Free-text steering on the generic fallback**
   - Render the fallback `DiagnosticBranch("The AI guide failed. Is it better or worse now?", "Better", "Worse", "Tap an answer to retry the AI guide, or type what changed in your own words.")`.
   - Assert the **Or Tell FixFlow What You See** textbox is visible with helper description.
   - Type a reply, submit, assert busy state disables buttons/textarea/Send and shows “Preparing next step…”, then assert the next question appears and receives focus.
10. **Free-text validation and failure recovery**
   - Empty submit shows inline alert and does not call the action.
   - Action failure shows inline alert, preserves the typed text, and re-enables Send.
11. **iMessage free-text steering**
   - In `convex/linq-webhook.test.ts`, a non-YES/NO reply to an existing thread calls `submitReply`, advances the step, persists the reply on the `linq` channel, and sends the updated board link.
12. **Two verified videos**
   - Render a board with two verified videos; assert both cards, numbered kickers, two iframes, and distinct anchors (`#ff-step-video`, `#ff-step-video-2`).
   - Finder returns at most 2 transcript-verified videos and excludes all previous-step URLs.
13. **Transcript-match Luxor receipt**
   - Render a board with a `VerifyReceipt` and verified video; assert the receipt shows `Verified by FixFlow`, the matched label/value, and sandbox id above the video.
   - Unit tests cover exact quote validation, fabricated quote rejection, no-match plans, and script validation.
   - Convex integration test mocks the LLM comparison and Luxor worker; assert the receipt/event are saved after video resolution and stale step calls are ignored.
14. **Board-generation fallback resilience**
   - Unit tests cover retrying once after invalid markup or a request error, the corrective retry message, and the explicit fallback copy.
   - Adapter test covers the non-streaming fallback when the stream is empty or invalid.
   - Convex integration test asserts `fallbackUsed` and `generationError` are persisted, logged, and cleared after a later successful turn.

## 9. Decisions to confirm before building

1. **Video placement:** keep `VideoGuide` last with the “Watch how to check this ↓” anchor (recommended for compatibility), or move it directly under the question card.
2. **No-video fallback:** omit the video card (recommended), or show a generic symptom overview labeled “General Overview”.
3. **Video latency:** two-phase background enrichment with skeleton (recommended), or synchronous lookup inside the turn.
