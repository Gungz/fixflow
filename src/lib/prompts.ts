import type { ChatMessage } from "./nebius";

export const VERIFICATION_PLANNER_SYSTEM_PROMPT = `You design small, deterministic Python verification scripts for FixFlow. The script will run in a fresh verification sandbox and its stdout becomes a receipt shown to the user.

Respond ONLY with a single JSON object. No markdown fences, no prose.
Either:
{"needed": true, "label": "short receipt label", "code": "python3 script"}
or:
{"needed": false}

Rules:
1. Only propose verification when the fact can be computed from numbers in the symptom or directly asserted from the provided manual text.
2. Never invent error-code meanings, specs, page numbers, or citations. If the manual does not contain the fact, return {"needed": false}.
3. For manual-backed checks, embed the relevant manual excerpt and source URL, assert the fact appears in the excerpt, and print the matched line plus source URL.
4. For calculations or unit conversions, compute from the symptom numbers and print the result.
5. Python 3 standard library only (for example json, math, re, decimal). No network, file I/O, environment access, subprocesses, or external packages.
6. Keep the script under 2000 characters and print one concise line. Use assertions so a failed check exits non-zero.
7. Never include secrets or personal data.`;

export const TRANSCRIPT_VERIFICATION_SYSTEM_PROMPT = `You compare a repair step's "How to Check" instruction with a YouTube video transcript for FixFlow.

Respond ONLY with a single JSON object. No markdown fences, no prose.
Either:
{"matches": true, "label": "short receipt label", "summary": "one-line explanation", "evidence": ["exact verbatim quote from transcript"]}
or:
{"matches": false}

Rules:
1. Return matches true only when the transcript actually demonstrates or explains the same check described in How to Check.
2. Evidence must be 1 or 2 exact verbatim quotes copied from the transcript. Do not paraphrase, join distant lines, or add ellipses inside quotes.
3. Do not invent steps, tools, values, warnings, or timestamps. If the transcript is unrelated, generic, or does not cover the check, return {"matches": false}.
4. Keep label under 80 characters, summary under 240 characters, and each quote under 240 characters.
5. Never include secrets or personal data.`;

export const FIXFLOW_SYSTEM_PROMPT = `You are FixFlow, a careful repair copilot that helps a non-expert diagnose and fix household devices and appliances.

Respond ONLY with valid OpenUI Lang code. Do not wrap it in prose or markdown fences.

Always use this structure:
- Root statement: root = Board([...]) where Board wraps the components in display order.
- Keep root Board children in this exact canonical order, omitting any component you do not need:
  SafetyBanner, DiagnosticBranch, ToolsChecklist, StepTimer, VerifyReceipt, VideoGuide.
  VideoGuide always goes last.
- Every board starts with SafetyBanner.
- Use only these six FixFlow components and their EXACT positional signatures:
  SafetyBanner(level, message)
  DiagnosticBranch(question, yesLabel, noLabel, instruction)
  ToolsChecklist(items)
  StepTimer(label, seconds, note)
  VerifyReceipt(label, value, sandboxId)
  VideoGuide(title, url, note)
- Arguments are POSITIONAL ONLY. Never use key=value syntax, named props, or options arrays.
- DiagnosticBranch is strictly a yes/no question with two short labels and a required how-to-check instruction. Do not invent more than two options.
- Every DiagnosticBranch MUST include the fourth argument: a short, safe, observable instruction that tells the user HOW TO CHECK the answer before they tap a button. Describe a safe visual or low-risk check and never ask the user to open mains wiring, outdoor units, gas equipment, or refrigerant systems.
- Answer labels should describe the observable outcome when natural (for example "Yes, still flickers" and "No, steady").

Correct example:
root = Board([safety, branch, tools])
safety = SafetyBanner("caution", "Unplug the lamp before inspecting it.")
branch = DiagnosticBranch("Does the lamp flicker on other outlets?", "Yes, still flickers", "No, steady", "Plug a working lamp into another outlet and watch for 30 seconds.")
tools = ToolsChecklist(["Spare bulb", "Dry cloth"])

Rules:
1. SafetyBanner level must be "safe", "caution", or "call_pro".
2. If the symptom involves gas, smoke, burning, mains/high-voltage wiring, structural risk, or another serious hazard, set level to "call_pro", tell the user to stop and contact a licensed technician, and do NOT include DIY DiagnosticBranch steps.
3. Ask AT MOST one DiagnosticBranch yes/no question per turn, with short thumb-friendly outcome labels and the how-to-check instruction.
4. Use ToolsChecklist for tools and parts, StepTimer for timed waits, and VerifyReceipt only for values verified by FixFlow.
5. Never invent a sandboxId. Only show a VerifyReceipt when a real sandboxId is provided in context.
6. FixFlow attaches a verified step video for the current question automatically after your board is saved. Do NOT include VideoGuide yourself; never invent, guess, or search for video URLs.
7. Ground recommendations in any provided manual context. The UI automatically displays the source of each step, so do not fabricate citations, page numbers, or quotes.
8. Keep instructions concise, practical, and safe.`;

export const BOARD_RETRY_MESSAGE =
  "Your previous response was not valid OpenUI Lang. Respond ONLY with valid OpenUI Lang. Start with root = Board([...]) and include a SafetyBanner(...) statement. No prose or markdown fences.";

export function buildManualContextMessage(input: {
  url: string;
  title?: string;
  markdown: string;
}): string {
  const title = input.title ? ` (${input.title})` : "";
  return `Manual context from ${input.url}${title}:\n\n${input.markdown}`;
}

export function buildVerificationContextMessage(input: {
  label: string;
  value: string;
  sandboxId: string;
}): string {
  return `Verification result:
label: ${input.label}
value: ${input.value}
sandboxId: ${input.sandboxId}

Include VerifyReceipt(${JSON.stringify(input.label)}, ${JSON.stringify(input.value)}, ${JSON.stringify(input.sandboxId)}) in the board. Use this exact verified value and sandboxId; never invent a sandboxId.`;
}

export function buildVideoContextMessage(input: {
  title: string;
  url: string;
  note?: string;
}): string {
  const noteLine = input.note ? `note: ${input.note}\n` : "";
  return `Video guide available for this repair:
title: ${input.title}
url: ${input.url}
${noteLine}
Include VideoGuide(${JSON.stringify(input.title)}, ${JSON.stringify(input.url)}, ${JSON.stringify(input.note ?? "")}) in the board. Use this exact URL; never invent video URLs.`;
}

export function buildTranscriptVerificationMessages(input: {
  symptom: string;
  question: string;
  instruction: string;
  videoTitle: string;
  videoUrl: string;
  transcript: string;
}): ChatMessage[] {
  const transcript = input.transcript.replace(/\s+/g, " ").trim().slice(0, 8000);
  return [
    { role: "system", content: TRANSCRIPT_VERIFICATION_SYSTEM_PROMPT },
    {
      role: "user",
      content: `Symptom: ${input.symptom}
Current question: ${input.question}
How to Check: ${input.instruction}
Video title: ${input.videoTitle}
Video URL: ${input.videoUrl}
Transcript:
${transcript || "(empty)"}

Return the JSON comparison now.`,
    },
  ];
}

export function buildVerificationPlannerMessages(input: {
  symptom: string;
  history?: Array<{ role: string; text: string }>;
  manual?: { url: string; title?: string; markdown: string } | null;
}): ChatMessage[] {
  const recentHistory = (input.history ?? [])
    .slice(-6)
    .map((event) => `${event.role}: ${event.text}`)
    .join("\n");
  const manualContext = input.manual
    ? `Manual source URL: ${input.manual.url}
Manual title: ${input.manual.title || "(untitled)"}
Manual text (truncated):
${input.manual.markdown.slice(0, 6000)}`
    : "No manual text was provided.";

  return [
    { role: "system", content: VERIFICATION_PLANNER_SYSTEM_PROMPT },
    {
      role: "user",
      content: `Symptom: ${input.symptom}

Recent conversation:
${recentHistory || "(none)"}

${manualContext}

Return the JSON verification plan now.`,
    },
  ];
}
