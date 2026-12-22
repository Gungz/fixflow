import type { ChatMessage } from "./nebius";
import {
  buildTranscriptVerificationMessages,
  buildVerificationPlannerMessages,
} from "./prompts";
import {
  buildVerificationRequest,
  validateVerificationRequest,
  type VerificationManual,
  type VerificationRequest,
} from "./luxor";

export type VerificationPlanInput = {
  symptom: string;
  history?: Array<{ role: string; text: string }>;
  manual?: VerificationManual | null;
};

export type VerificationPlanGenerator = (
  messages: ChatMessage[],
) => Promise<string>;

const VERIFICATION_CUE_PATTERN =
  /\b(?:error|fault|code|how\s+many|how\s+much|calculate|convert|spec|specification|voltage|volts?|amps?|current|watts?|ohms?|fuse|torque|pressure|temperature|capacity|btu|kw|kwh|psi|bar|nm|liters?|litres?|gallons?)\b|\d/i;

const ERROR_CODE_PATTERN = /\b([A-Z]{1,2}\d{1,2})\b/;

export function shouldAskAiForVerification(
  input: VerificationPlanInput,
): boolean {
  if (!VERIFICATION_CUE_PATTERN.test(input.symptom)) return false;
  if (ERROR_CODE_PATTERN.test(input.symptom) && !input.manual) return false;
  return true;
}

export function parseVerificationPlan(raw: string): VerificationRequest | null {
  let text = raw.trim();
  const fence = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n?```$/i);
  if (fence) text = fence[1].trim();

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  if (record.needed === false) return null;
  if (record.needed !== true) return null;

  const request = validateVerificationRequest(record);
  if (!request) return null;
  return { ...request, basis: "ai" };
}

export async function planVerificationRequest(
  input: VerificationPlanInput,
  deps: {
    generatePlan?: VerificationPlanGenerator;
  } = {},
): Promise<VerificationRequest | null> {
  const deterministic = buildVerificationRequest(input.symptom, {
    manual: input.manual,
  });
  if (deterministic) return deterministic;

  if (!deps.generatePlan || !shouldAskAiForVerification(input)) {
    return null;
  }

  try {
    const messages = buildVerificationPlannerMessages({
      symptom: input.symptom,
      history: input.history,
      manual: input.manual,
    });
    const raw = await deps.generatePlan(messages);
    return parseVerificationPlan(raw);
  } catch {
    return null;
  }
}

export type TranscriptVerificationInput = {
  symptom: string;
  question: string;
  instruction: string;
  video: {
    title: string;
    url: string;
    transcript: string;
  };
};

export type TranscriptVerificationPlan = {
  label: string;
  summary: string;
  evidence: string[];
};

function parseJsonRecord(raw: string): Record<string, unknown> | null {
  let text = raw.trim();
  const fence = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n?```$/i);
  if (fence) text = fence[1].trim();

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return null;

  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function normalizeForMatch(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

export function parseTranscriptVerificationPlan(
  raw: string,
  transcript: string,
): TranscriptVerificationPlan | null {
  const record = parseJsonRecord(raw);
  if (!record || record.matches !== true) return null;

  const rawLabel =
    typeof record.label === "string"
      ? record.label.replace(/\s+/g, " ").trim()
      : "";
  const rawSummary =
    typeof record.summary === "string"
      ? record.summary.replace(/\s+/g, " ").trim()
      : "";
  if (!rawSummary) return null;

  const rawEvidence = Array.isArray(record.evidence) ? record.evidence : [];
  if (rawEvidence.length < 1 || rawEvidence.length > 2) return null;

  const haystack = normalizeForMatch(transcript);
  if (!haystack) return null;

  const evidence: string[] = [];
  const seen = new Set<string>();
  for (const item of rawEvidence) {
    if (typeof item !== "string") return null;
    const quote = item.replace(/\s+/g, " ").trim();
    if (quote.length < 8 || quote.length > 240) return null;
    const normalized = normalizeForMatch(quote);
    if (!haystack.includes(normalized)) return null;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    evidence.push(quote);
  }
  if (evidence.length === 0) return null;

  return {
    label: rawLabel ? truncateText(rawLabel, 80) : "Video matches check",
    summary: truncateText(rawSummary, 240),
    evidence,
  };
}

function buildTranscriptWindow(
  transcript: string,
  evidence: string[],
): string {
  const normalizedTranscript = transcript.replace(/\s+/g, " ").trim();
  const lowerTranscript = normalizedTranscript.toLowerCase();
  const windows: string[] = [];
  for (const quote of evidence) {
    const normalizedQuote = normalizeForMatch(quote);
    const index = lowerTranscript.indexOf(normalizedQuote);
    if (index === -1) continue;
    const start = Math.max(0, index - 300);
    const end = Math.min(
      lowerTranscript.length,
      index + normalizedQuote.length + 300,
    );
    windows.push(lowerTranscript.slice(start, end));
  }
  return windows.join(" ... ");
}

function buildTranscriptVerificationScript(input: {
  summary: string;
  evidence: string[];
  transcriptWindow: string;
  videoUrl: string;
}): string {
  const summary = truncateText(input.summary, 200);
  return [
    `transcript = ${JSON.stringify(input.transcriptWindow)}`,
    `quotes = ${JSON.stringify(input.evidence)}`,
    `video_url = ${JSON.stringify(input.videoUrl)}`,
    `summary = ${JSON.stringify(summary)}`,
    "def norm(value):",
    "    return ' '.join(value.lower().split())",
    "haystack = norm(transcript)",
    "for quote in quotes:",
    "    assert norm(quote) in haystack, 'evidence quote not found in transcript'",
    "matched = quotes[0][:180]",
    "print(f'“{matched}” — {summary} (source: {video_url})')",
  ].join("\n");
}

export async function planTranscriptVerificationRequest(
  input: TranscriptVerificationInput,
  deps: {
    generatePlan?: VerificationPlanGenerator;
  } = {},
): Promise<VerificationRequest | null> {
  if (!deps.generatePlan) return null;

  const instruction = input.instruction.replace(/\s+/g, " ").trim();
  const transcript = input.video.transcript.replace(/\s+/g, " ").trim();
  if (!instruction || !transcript) return null;

  try {
    const messages = buildTranscriptVerificationMessages({
      symptom: input.symptom,
      question: input.question,
      instruction,
      videoTitle: input.video.title,
      videoUrl: input.video.url,
      transcript,
    });
    const raw = await deps.generatePlan(messages);
    const plan = parseTranscriptVerificationPlan(raw, transcript);
    if (!plan) return null;

    const transcriptWindow = buildTranscriptWindow(transcript, plan.evidence);
    if (!transcriptWindow) return null;

    const code = buildTranscriptVerificationScript({
      summary: plan.summary,
      evidence: plan.evidence,
      transcriptWindow,
      videoUrl: input.video.url,
    });
    const request = validateVerificationRequest({
      label: plan.label,
      code,
    });
    if (!request) return null;
    return { ...request, basis: "transcript" };
  } catch {
    return null;
  }
}
