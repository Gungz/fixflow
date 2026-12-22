import { Webhook } from "standardwebhooks";

export const LINQ_API_BASE_URL = "https://api.linqapp.com/api/partner";

export type LinqWebhookEvent = {
  eventId: string;
  eventType: string;
  chatId: string;
  senderHandle: string;
  text: string;
  direction: "inbound" | "outbound" | "unknown";
  isGroup: boolean;
};

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function verifyLinqWebhook(
  body: string,
  headers: Record<string, string>,
  secret: string,
): unknown {
  if (!secret) {
    throw new Error("LINQ_WEBHOOK_SECRET is not configured");
  }
  const webhook = new Webhook(secret);
  return webhook.verify(body, headers);
}

export function parseLinqWebhook(payload: unknown): LinqWebhookEvent | null {
  const root = asRecord(payload);
  const data = asRecord(root.data ?? root);
  const chat = asRecord(data.chat);
  const sender = asRecord(data.sender_handle ?? data.sender);

  const eventId = asString(root.event_id ?? root.id);
  const eventType = asString(root.event_type ?? root.type);
  const chatId =
    asString(chat.id) ||
    asString(data.chat_id) ||
    asString(data.chatId) ||
    asString(data.thread_id);
  const senderHandle =
    asString(sender.handle) ||
    asString(sender.phone_number) ||
    asString(sender.address) ||
    asString(data.sender_handle) ||
    asString(data.from);

  const partsValue = Array.isArray(data.parts)
    ? data.parts
    : Array.isArray(asRecord(data.message).parts)
      ? (asRecord(data.message).parts as unknown[])
      : [];
  const textFromParts = partsValue
    .map((part) => asRecord(part))
    .filter((part) => part.type === "text")
    .map((part) => asString(part.value) || asString(part.text))
    .filter(Boolean)
    .join(" ")
    .trim();

  const text =
    textFromParts ||
    asString(data.text) ||
    (typeof data.message === "string" ? data.message.trim() : "");

  const directionValue = asString(data.direction);
  const direction: LinqWebhookEvent["direction"] =
    directionValue === "inbound" || directionValue === "outbound"
      ? directionValue
      : data.is_from_me === true
        ? "outbound"
        : data.is_from_me === false
          ? "inbound"
          : "unknown";

  const isGroup = chat.is_group === true || data.is_group === true;

  return {
    eventId,
    eventType,
    chatId,
    senderHandle,
    text,
    direction,
    isGroup,
  };
}

export function isOptOutMessage(text: string): boolean {
  const trimmed = text.trim();
  if (
    /^(stop|unsubscribe|optout|opt out|opt-out|cancel|end|quit)$/i.test(trimmed)
  ) {
    return true;
  }
  return /\b(stop messaging|stop texting|do not (text|message)|don'?t (text|message))\b/i.test(
    trimmed,
  );
}

export function isSolvedMessage(text: string): boolean {
  return /^(solved|fixed|issue solved|it'?s (fixed|solved)|that fixed it)$/i.test(
    text.trim(),
  );
}

const LINQ_FEEDBACK_OPTIONS: Record<string, string> = {
  "1": "How to Check",
  "2": "Video",
  "3": "Verification",
};

export function parseLinqFeedbackReply(text: string): {
  helpful: string[];
  text?: string;
} {
  const trimmed = text.trim();
  const tokens = trimmed
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length > 0 && tokens.every((token) => token in LINQ_FEEDBACK_OPTIONS)) {
    return {
      helpful: Array.from(
        new Set(tokens.map((token) => LINQ_FEEDBACK_OPTIONS[token])),
      ),
    };
  }
  return { helpful: [], ...(trimmed ? { text: trimmed } : {}) };
}

export function buildLinqSolvedReplyText(input: {
  slug: string;
  appUrl: string;
}): string {
  const baseUrl = input.appUrl.replace(/\/+$/, "");
  const link = `${baseUrl}/s/${input.slug}`;
  return `FixFlow: Issue solved — no more questions. What helped most? Reply 1 How to Check, 2 Video, 3 Verification, or type a note. Live board: ${link}`;
}

export function buildLinqFeedbackThanksText(input: {
  slug: string;
  appUrl: string;
}): string {
  const baseUrl = input.appUrl.replace(/\/+$/, "");
  const link = `${baseUrl}/s/${input.slug}`;
  return `FixFlow: Thanks — feedback saved. Live board: ${link}`;
}

export function buildLinqReplyText(input: {
  slug: string;
  markup: string;
  appUrl: string;
}): string {
  const baseUrl = input.appUrl.replace(/\/+$/, "");
  const link = `${baseUrl}/s/${input.slug}`;
  const branch = extractBranchForReply(input.markup);

  if (!branch) {
    return `FixFlow: Potential hazard detected. Contact a licensed technician before continuing. Live board: ${link}`;
  }

  return `FixFlow: ${branch.question} Reply YES or NO, or open your live board: ${link}`.slice(
    0,
    320,
  );
}

function extractBranchForReply(
  markup: string,
): { question: string } | null {
  const match = markup.match(
    /DiagnosticBranch\s*\(\s*("(?:[^"\\]|\\.)*")/,
  );
  if (!match) return null;
  try {
    return { question: JSON.parse(match[1]) as string };
  } catch {
    return null;
  }
}

export type LinqSendInput = {
  to: string;
  text: string;
  idempotencyKey?: string;
};

export type LinqSendResult = {
  chatId: string;
  messageId: string;
};

export type LinqClientOptions = {
  apiKey: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
};

export class LinqSendError extends Error {
  readonly status: number;
  readonly code: number | null;
  readonly retryAfter: string | null;

  constructor(input: {
    status: number;
    code?: number | null;
    message?: string;
    retryAfter?: string | null;
  }) {
    super(input.message || `Linq send failed (${input.status})`);
    this.name = "LinqSendError";
    this.status = input.status;
    this.code = input.code ?? null;
    this.retryAfter = input.retryAfter ?? null;
  }
}

export function isLinqOptOutError(error: unknown): boolean {
  return error instanceof LinqSendError && error.status === 403 && error.code === 2024;
}

export function createLinqClient({
  apiKey,
  fetchImpl = fetch,
  baseUrl = LINQ_API_BASE_URL,
}: LinqClientOptions) {
  return {
    async sendMessage(input: LinqSendInput): Promise<LinqSendResult> {
      if (!apiKey) {
        throw new Error("LINQ_API_V3_API_KEY is not configured");
      }

      const endpoint = `${baseUrl.replace(/\/+$/, "")}/v3/messages`;
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      };
      if (input.idempotencyKey) {
        headers["Idempotency-Key"] = input.idempotencyKey;
      }

      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          to: [input.to],
          message: {
            parts: [{ type: "text", value: input.text }],
          },
        }),
      });

      if (!response.ok) {
        const payload = asRecord(await response.json().catch(() => ({})));
        const error = asRecord(payload.error);
        const code =
          typeof error.code === "number"
            ? error.code
            : typeof error.code === "string" && error.code.trim()
              ? Number(error.code)
              : null;
        throw new LinqSendError({
          status: response.status,
          code: Number.isFinite(code) ? code : null,
          message:
            asString(error.message) || `Linq send failed (${response.status})`,
          retryAfter:
            response.headers.get("retry-after") ??
            (typeof error.retry_after === "string" ? error.retry_after : null),
        });
      }

      const payload = asRecord(await response.json());
      const chat = asRecord(payload.chat);
      const message = asRecord(payload.message);
      return {
        chatId: asString(payload.chat_id) || asString(chat.id),
        messageId:
          asString(message.id) ||
          asString(payload.message_id) ||
          asString(payload.id),
      };
    },
  };
}
