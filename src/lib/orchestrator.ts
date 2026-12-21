import type { ChatMessage } from "./nebius";
import {
  buildManualContextMessage,
  buildVerificationContextMessage,
  buildVideoContextMessage,
  FIXFLOW_SYSTEM_PROMPT,
} from "./prompts";
import { detectFirstUrl } from "./url";
import {
  extractVideoLinks,
  findCuratedVideo,
  type VideoGuideRef,
} from "./videos";

export type VerificationContext = {
  label: string;
  value: string;
  sandboxId: string;
};

export type SafetyLevel = "safe" | "caution" | "call_pro";

export type HistoryEvent = {
  role: "user" | "agent" | "luxor";
  text: string;
};

export type ScrapedManual = {
  url: string;
  title?: string;
  markdown: string;
};

export type RunTurnInput = {
  symptom: string;
  safetyLevel: SafetyLevel;
  history: HistoryEvent[];
  verification?: VerificationContext;
};

export type RunTurnAdapters = {
  scrapeUrl: (url: string) => Promise<ScrapedManual>;
  generateBoard: (input: {
    messages: ChatMessage[];
    onToken?: (partial: string) => void;
  }) => Promise<string>;
};

export type RunTurnResult = {
  markup: string;
  fallbackUsed: boolean;
  safetyBlocked: boolean;
  scrapedUrl?: string;
  scrapedTitle?: string;
  video?: VideoGuideRef;
  scrapeError?: string;
  generationError?: string;
};

export function normalizeMarkup(raw: string): string {
  let text = raw.trim();
  const fence = text.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n?```$/);
  if (fence) {
    text = fence[1].trim();
  }
  return text;
}

export function isLikelyValidBoard(markup: string): boolean {
  const text = normalizeMarkup(markup);
  if (!/^root\s*=\s*Board\s*\(/.test(text)) return false;
  if (!/\bSafetyBanner\s*\(/.test(text)) return false;
  return true;
}

export function buildHazardMarkup(): string {
  return `root = Board([safety])
safety = SafetyBanner("call_pro", "Potential hazard detected. Stop and contact a licensed technician before continuing.")`;
}

export function buildFallbackMarkup(safetyLevel: SafetyLevel): string {
  const level: SafetyLevel = safetyLevel === "call_pro" ? "caution" : safetyLevel;
  const message =
    level === "caution"
      ? "Start with a cautious visual check. Turn off power or water at the source if it is safe to reach."
      : "Start with a safe visual check and confirm the device is powered off before touching anything.";
  return `root = Board([safety, branch])
safety = SafetyBanner(${JSON.stringify(level)}, ${JSON.stringify(message)})
branch = DiagnosticBranch("What changed after the last step?", "Better", "Worse")`;
}

export function ensureReceipt(
  markup: string,
  receipt: VerificationContext,
): string {
  const receiptStatement = `verifiedReceipt = VerifyReceipt(${JSON.stringify(
    receipt.label,
  )}, ${JSON.stringify(receipt.value)}, ${JSON.stringify(receipt.sandboxId)})`;

  if (
    markup.includes("VerifyReceipt(") &&
    markup.includes(JSON.stringify(receipt.sandboxId))
  ) {
    return markup;
  }

  const rootMatch = markup.match(/^root\s*=\s*Board\s*\(\[([\s\S]*?)\]\)/m);
  if (!rootMatch) {
    const fallback = buildFallbackMarkup("safe");
    const fallbackRoot = fallback.match(/^root\s*=\s*Board\s*\(\[([\s\S]*?)\]\)/m);
    if (!fallbackRoot) return markup;
    const updatedFallback = fallback.replace(
      fallbackRoot[0],
      `root = Board([${fallbackRoot[1].trimEnd()}, verifiedReceipt])`,
    );
    return `${updatedFallback}\n${receiptStatement}`;
  }

  const children = rootMatch[1].trimEnd();
  const updatedRoot = `root = Board([${children}, verifiedReceipt])`;
  return `${markup.replace(rootMatch[0], updatedRoot)}\n${receiptStatement}`;
}

function stripUnverifiedVideos(markup: string, allowedUrls: string[]): string {
  const statementPattern =
    /^([A-Za-z_]\w*)\s*=\s*VideoGuide\s*\(([^\n]*)\)\s*$/gm;
  const matches = Array.from(markup.matchAll(statementPattern));
  const removed: string[] = [];
  let result = markup;

  for (const match of matches) {
    const allowed = allowedUrls.some((url) => match[2].includes(url));
    if (!allowed) {
      removed.push(match[1]);
      result = result.replace(match[0], "");
    }
  }

  if (removed.length === 0) return result;

  const rootMatch = result.match(/^root\s*=\s*Board\s*\(\[([\s\S]*?)\]\)/m);
  if (rootMatch) {
    const children = rootMatch[1]
      .split(",")
      .map((child) => child.trim())
      .filter((child) => child.length > 0 && !removed.includes(child))
      .join(", ");
    result = result.replace(rootMatch[0], `root = Board([${children}])`);
  }

  return result.replace(/\n{3,}/g, "\n\n").trim();
}

export function ensureVideo(
  markup: string,
  video?: VideoGuideRef | null,
): string {
  if (!video) return markup;

  const result = stripUnverifiedVideos(markup, [video.url]);
  if (
    result.includes("VideoGuide(") &&
    result.includes(JSON.stringify(video.url))
  ) {
    return result;
  }

  const statement = `stepVideoGuide = VideoGuide(${JSON.stringify(
    video.title,
  )}, ${JSON.stringify(video.url)}, ${JSON.stringify(video.note ?? "")})`;
  const rootMatch = result.match(/^root\s*=\s*Board\s*\(\[([\s\S]*?)\]\)/m);

  if (!rootMatch) {
    const fallback = buildFallbackMarkup("safe");
    const fallbackRoot = fallback.match(
      /^root\s*=\s*Board\s*\(\[([\s\S]*?)\]\)/m,
    );
    if (!fallbackRoot) return result;
    const updatedFallback = fallback.replace(
      fallbackRoot[0],
      `root = Board([${fallbackRoot[1].trimEnd()}, stepVideoGuide])`,
    );
    return `${updatedFallback}\n${statement}`;
  }

  const children = rootMatch[1].trimEnd();
  const updatedRoot = `root = Board([${children}, stepVideoGuide])`;
  return `${result.replace(rootMatch[0], updatedRoot)}\n${statement}`;
}

export function extractBranch(markup: string): {
  question: string;
  yesLabel: string;
  noLabel: string;
} | null {
  const match = markup.match(
    /DiagnosticBranch\s*\(\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*("(?:[^"\\]|\\.)*"))?(?:\s*,\s*("(?:[^"\\]|\\.)*"))?/,
  );
  if (!match) return null;
  try {
    const question = JSON.parse(match[1]) as string;
    const yesLabel = match[2] ? (JSON.parse(match[2]) as string) : "Yes";
    const noLabel = match[3] ? (JSON.parse(match[3]) as string) : "No";
    return { question, yesLabel, noLabel };
  } catch {
    return null;
  }
}

export function extractBranchQuestion(markup: string): string | null {
  return extractBranch(markup)?.question ?? null;
}

function toChatMessages(history: HistoryEvent[]): ChatMessage[] {
  return history.map((event) => ({
    role: event.role === "user" ? "user" : "assistant",
    content: event.text,
  }));
}

export async function runTurn(
  input: RunTurnInput,
  adapters: RunTurnAdapters,
): Promise<RunTurnResult> {
  if (input.safetyLevel === "call_pro") {
    return {
      markup: buildHazardMarkup(),
      fallbackUsed: false,
      safetyBlocked: true,
    };
  }

  const messages: ChatMessage[] = [
    { role: "system", content: FIXFLOW_SYSTEM_PROMPT },
    ...toChatMessages(input.history),
  ];

  let scrapedUrl: string | undefined;
  let scrapedTitle: string | undefined;
  let scrapeError: string | undefined;
  let videoGuide: VideoGuideRef | undefined =
    findCuratedVideo(input.symptom) ?? undefined;
  const directVideo = extractVideoLinks(input.symptom)[0];
  if (directVideo) videoGuide = directVideo;

  const url = detectFirstUrl(input.symptom);
  if (url) {
    try {
      const manual = await adapters.scrapeUrl(url);
      scrapedUrl = manual.url || url;
      scrapedTitle = manual.title?.trim() || undefined;
      const manualVideo = extractVideoLinks(manual.markdown)[0];
      if (manualVideo) videoGuide = manualVideo;
      messages.push({
        role: "user",
        content: buildManualContextMessage({
          url: scrapedUrl,
          title: manual.title,
          markdown: manual.markdown,
        }),
      });
    } catch (error) {
      scrapeError = error instanceof Error ? error.message : String(error);
    }
  }

  if (input.verification) {
    messages.push({
      role: "user",
      content: buildVerificationContextMessage(input.verification),
    });
  }

  if (videoGuide) {
    messages.push({
      role: "user",
      content: buildVideoContextMessage(videoGuide),
    });
  }

  const withExtras = (markup: string) => {
    const withReceipt = input.verification
      ? ensureReceipt(markup, input.verification)
      : markup;
    return ensureVideo(withReceipt, videoGuide);
  };

  try {
    const raw = await adapters.generateBoard({ messages });
    const markup = normalizeMarkup(raw);
    if (!isLikelyValidBoard(markup)) {
      return {
        markup: withExtras(buildFallbackMarkup(input.safetyLevel)),
        fallbackUsed: true,
        safetyBlocked: false,
        scrapedUrl,
        scrapedTitle,
        video: videoGuide,
        scrapeError,
      };
    }
    return {
      markup: withExtras(markup),
      fallbackUsed: false,
      safetyBlocked: false,
      scrapedUrl,
      scrapedTitle,
      video: videoGuide,
      scrapeError,
    };
  } catch (error) {
    return {
      markup: withExtras(buildFallbackMarkup(input.safetyLevel)),
      fallbackUsed: true,
      safetyBlocked: false,
      scrapedUrl,
      scrapedTitle,
      video: videoGuide,
      scrapeError,
      generationError: error instanceof Error ? error.message : String(error),
    };
  }
}
