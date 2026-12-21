import {
  canonicalizeBoardMarkup,
  extractBranch,
  extractBranchQuestion,
  normalizeBoardText,
  stripVideoGuides,
} from "./board";
import type { ChatMessage } from "./nebius";
import {
  buildManualContextMessage,
  buildVerificationContextMessage,
  FIXFLOW_SYSTEM_PROMPT,
} from "./prompts";
import { detectFirstUrl } from "./url";
import type { VideoGuideRef } from "./videos";

export { extractBranch, extractBranchQuestion };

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

export type SourceSearchResult = {
  url: string;
  title?: string;
  description?: string;
};

export type SourceSearchOptions = {
  categories?: string[];
};

export type RunTurnInput = {
  symptom: string;
  safetyLevel: SafetyLevel;
  history: HistoryEvent[];
  verification?: VerificationContext;
};

export type RunTurnAdapters = {
  scrapeUrl: (url: string) => Promise<ScrapedManual>;
  searchSources?: (
    query: string,
    options?: SourceSearchOptions,
  ) => Promise<SourceSearchResult[]>;
  generateBoard: (input: {
    messages: ChatMessage[];
    onToken?: (partial: string) => void;
  }) => Promise<string>;
  verify?: (input: {
    symptom: string;
    history: HistoryEvent[];
    manual?: ScrapedManual | null;
  }) => Promise<VerificationContext | undefined>;
};

export type RunTurnResult = {
  markup: string;
  fallbackUsed: boolean;
  safetyBlocked: boolean;
  scrapedUrl?: string;
  scrapedTitle?: string;
  scrapedExcerpt?: string;
  scrapeError?: string;
  generationError?: string;
};

export function normalizeMarkup(raw: string): string {
  return normalizeBoardText(raw);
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
branch = DiagnosticBranch("What changed after the last step?", "Better", "Worse", "Compare how the device behaves now with how it behaved before the last step.")`;
}

const ERROR_CODE_PATTERN = /\b([A-Z]{1,2}\d{1,2})\b/;
const AUTO_SEARCH_CUE_PATTERN =
  /\b(?:error|fault|code|manual|service|spec|specification|model|repair\s+guide|troubleshoot)\b/i;
const BLOCKED_SOURCE_HOSTS = [
  "youtube.com",
  "youtu.be",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "pinterest.com",
  "reddit.com",
  "justanswer.com",
  "scribd.com",
  "quora.com",
  "google.com",
];
const SOURCE_STOP_WORDS = new Set([
  "with",
  "when",
  "what",
  "this",
  "that",
  "from",
  "have",
  "does",
  "blinking",
  "error",
  "code",
  "fault",
  "manual",
  "repair",
  "guide",
  "service",
  "troubleshoot",
]);

export function shouldAutoSearchRepairSource(symptom: string): boolean {
  return (
    ERROR_CODE_PATTERN.test(symptom) || AUTO_SEARCH_CUE_PATTERN.test(symptom)
  );
}

export function buildRepairSourceQuery(symptom: string): string {
  const cleaned = symptom
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/\b(?:service\s+manual|repair\s+manual|manual)\b/i.test(cleaned)) {
    return cleaned;
  }
  if (ERROR_CODE_PATTERN.test(cleaned)) return `${cleaned} service manual`;
  return `${cleaned} repair manual`;
}

export function extractSourceExcerpt(
  markdown: string,
  symptom: string,
): string | undefined {
  const lines = markdown
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^[#>*\-\s|]+/, "")
        .replace(/\|/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((line) => line.length > 0);
  if (lines.length === 0) return undefined;

  const code = symptom.match(ERROR_CODE_PATTERN)?.[1];
  const codeLine = code
    ? lines.find((line) =>
        new RegExp(`\\b${code}\\b`, "i").test(line),
      )
    : undefined;
  const selected =
    codeLine ?? lines.find((line) => line.length >= 24) ?? lines[0];
  return selected.slice(0, 220);
}

function isBlockedSourceHost(hostname: string): boolean {
  return BLOCKED_SOURCE_HOSTS.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`),
  );
}

function scoreRepairSource(
  result: SourceSearchResult,
  symptom: string,
): number {
  let url: URL;
  try {
    url = new URL(result.url);
  } catch {
    return Number.NEGATIVE_INFINITY;
  }
  const hostname = url.hostname.replace(/^www\./, "").toLowerCase();
  if (isBlockedSourceHost(hostname)) return Number.NEGATIVE_INFINITY;

  const title = result.title?.trim() ?? "";
  const description = result.description?.trim() ?? "";
  const combined = `${title} ${url.pathname} ${description}`.toLowerCase();
  let score = 0;

  if (/\.pdf(?:$|[?#])/i.test(url.href)) score += 5;
  if (/(manual|service|handbook|datasheet|specification)/i.test(combined)) {
    score += 3;
  }
  if (/(error|fault|troubleshoot|diagnostic|repair)/i.test(combined)) {
    score += 2;
  }

  const tokens = symptom
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4 && !SOURCE_STOP_WORDS.has(token));
  for (const token of tokens) {
    if (hostname.includes(token) || combined.includes(token)) score += 2;
  }

  const code = symptom.match(ERROR_CODE_PATTERN)?.[1]?.toLowerCase();
  if (code && combined.includes(code)) score += 2;

  return score;
}

export function pickRepairSource(
  results: SourceSearchResult[],
  symptom: string,
): SourceSearchResult | null {
  let best: SourceSearchResult | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const result of results) {
    const score = scoreRepairSource(result, symptom);
    if (score > bestScore) {
      best = result;
      bestScore = score;
    }
  }
  return Number.isFinite(bestScore) ? best : null;
}

export function rankRepairSources(
  results: SourceSearchResult[],
  symptom: string,
): SourceSearchResult[] {
  return results
    .map((result) => ({
      result,
      score: scoreRepairSource(result, symptom),
    }))
    .filter((entry) => Number.isFinite(entry.score))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.result);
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

function normalizeVideoList(
  video?: VideoGuideRef | VideoGuideRef[] | null,
): VideoGuideRef[] {
  const raw = Array.isArray(video) ? video : video ? [video] : [];
  const seen = new Set<string>();
  const list: VideoGuideRef[] = [];
  for (const item of raw) {
    const url = item?.url?.trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    list.push({ ...item, url });
    if (list.length >= 2) break;
  }
  return list;
}

function buildVideoStatement(
  name: string,
  video: VideoGuideRef,
  index: number,
  total: number,
): string {
  const base = `${JSON.stringify(video.title)}, ${JSON.stringify(video.url)}, ${JSON.stringify(video.note ?? "")}`;
  if (total <= 1) return `${name} = VideoGuide(${base})`;
  const kicker = `Video ${index + 1} for This Question`;
  const anchorId = index === 0 ? "ff-step-video" : `ff-step-video-${index + 1}`;
  return `${name} = VideoGuide(${base}, ${JSON.stringify(kicker)}, ${JSON.stringify(anchorId)})`;
}

export function ensureVideos(
  markup: string,
  video?: VideoGuideRef | VideoGuideRef[] | null,
): string {
  const list = normalizeVideoList(video);
  if (list.length === 0) return markup;

  const result = stripUnverifiedVideos(markup, []);
  const names = list.map((_item, index) =>
    index === 0 ? "stepVideoGuide" : `stepVideoGuide${index + 1}`,
  );
  const statements = list.map((item, index) =>
    buildVideoStatement(names[index], item, index, list.length),
  );
  const refs = names.join(", ");
  const statementBlock = statements.join("\n");
  const rootMatch = result.match(/^root\s*=\s*Board\s*\(\[([\s\S]*?)\]\)/m);

  if (!rootMatch) {
    const fallback = buildFallbackMarkup("safe");
    const fallbackRoot = fallback.match(
      /^root\s*=\s*Board\s*\(\[([\s\S]*?)\]\)/m,
    );
    if (!fallbackRoot) return result;
    const updatedFallback = fallback.replace(
      fallbackRoot[0],
      `root = Board([${fallbackRoot[1].trimEnd()}, ${refs}])`,
    );
    return `${updatedFallback}\n${statementBlock}`;
  }

  const children = rootMatch[1].trimEnd();
  const updatedRoot = `root = Board([${children}, ${refs}])`;
  return `${result.replace(rootMatch[0], updatedRoot)}\n${statementBlock}`;
}

export function ensureVideo(
  markup: string,
  video?: VideoGuideRef | null,
): string {
  return ensureVideos(markup, video);
}

/**
 * Replace any videos on the board with the verified step videos, or remove all
 * videos when nothing verified for the current question.
 */
export function applyStepVideo(
  markup: string,
  video: VideoGuideRef | VideoGuideRef[] | null,
): string {
  const cleaned = stripVideoGuides(markup);
  const list = normalizeVideoList(video);
  if (list.length === 0) return canonicalizeBoardMarkup(cleaned);
  return canonicalizeBoardMarkup(ensureVideos(cleaned, list));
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
  let scrapedExcerpt: string | undefined;
  let scrapeError: string | undefined;
  let scrapedManual: ScrapedManual | undefined;

  const applyManual = (manual: ScrapedManual, fallbackUrl: string) => {
    const resolvedUrl = manual.url || fallbackUrl;
    scrapedManual = manual;
    scrapedUrl = resolvedUrl;
    scrapedTitle = manual.title?.trim() || undefined;
    scrapedExcerpt = extractSourceExcerpt(manual.markdown, input.symptom);
    messages.push({
      role: "user",
      content: buildManualContextMessage({
        url: resolvedUrl,
        title: manual.title,
        markdown: manual.markdown,
      }),
    });
  };

  const url = detectFirstUrl(input.symptom);
  if (url) {
    try {
      const manual = await adapters.scrapeUrl(url);
      applyManual(manual, url);
    } catch (error) {
      scrapeError = error instanceof Error ? error.message : String(error);
    }
  } else if (
    adapters.searchSources &&
    shouldAutoSearchRepairSource(input.symptom) &&
    !input.history.some((event) => event.role === "agent")
  ) {
    try {
      const errorCode = input.symptom.match(ERROR_CODE_PATTERN)?.[1];
      const results = await adapters.searchSources(
        buildRepairSourceQuery(input.symptom),
      );
      const candidates = rankRepairSources(results, input.symptom).slice(0, 3);
      for (const candidate of candidates) {
        try {
          const manual = await adapters.scrapeUrl(candidate.url);
          if (!manual.markdown.trim()) continue;
          if (
            errorCode &&
            !new RegExp(`\\b${errorCode}\\b`, "i").test(manual.markdown)
          ) {
            continue;
          }
          if (!manual.title && candidate.title) {
            manual.title = candidate.title;
          }
          applyManual(manual, candidate.url);
          break;
        } catch (error) {
          scrapeError =
            error instanceof Error ? error.message : String(error);
        }
      }
    } catch (error) {
      scrapeError = error instanceof Error ? error.message : String(error);
    }
  }

  let verification = input.verification;
  if (!verification && adapters.verify) {
    try {
      verification = await adapters.verify({
        symptom: input.symptom,
        history: input.history,
        manual: scrapedManual ?? null,
      });
    } catch {
      verification = undefined;
    }
  }

  if (verification) {
    messages.push({
      role: "user",
      content: buildVerificationContextMessage(verification),
    });
  }

  const withExtras = (markup: string) => {
    const withReceipt = verification
      ? ensureReceipt(markup, verification)
      : markup;
    // Step videos are resolved asynchronously after the question is saved, so
    // never keep a model-invented VideoGuide in the immediate board.
    return canonicalizeBoardMarkup(stripVideoGuides(withReceipt));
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
        scrapedExcerpt,
        scrapeError,
      };
    }
    return {
      markup: withExtras(markup),
      fallbackUsed: false,
      safetyBlocked: false,
      scrapedUrl,
      scrapedTitle,
      scrapedExcerpt,
      scrapeError,
    };
  } catch (error) {
    return {
      markup: withExtras(buildFallbackMarkup(input.safetyLevel)),
      fallbackUsed: true,
      safetyBlocked: false,
      scrapedUrl,
      scrapedTitle,
      scrapedExcerpt,
      scrapeError,
      generationError: error instanceof Error ? error.message : String(error),
    };
  }
}
