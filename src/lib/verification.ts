import type { ChatMessage } from "./nebius";
import { buildVerificationPlannerMessages } from "./prompts";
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
