import type { ScrapeResult, SearchResult } from "./firecrawl";
import {
  parseVideoUrl,
  type StepVideoContext,
  type StepVideoMatch,
} from "./videos";

export const MONID_RUN_ENDPOINT = "https://api.monid.ai/v1/run";

export const MONID_YOUTUBE_SEARCH_ENDPOINT = "/free/youtube/search";
export const MONID_YOUTUBE_TRANSCRIPT_ENDPOINT = "/free/youtube/transcript";
export const MONID_WEB_SEARCH_ENDPOINT = "/free/search";
export const MONID_PAGE_FETCH_ENDPOINT = "/free/fetch";

type MonidRunResponse<T> = {
  runId?: string;
  status?: string;
  output?: T;
  providerResponse?: {
    httpStatus?: number;
    error?: unknown;
  };
  errorCode?: string;
  message?: string;
};

export type MonidYouTubeVideo = {
  id?: string;
  url?: string;
  title?: string;
  channel?: { name?: string; handle?: string } | string;
  author?: { name?: string; handle?: string };
  durationSeconds?: number | null;
  text?: string;
};

type MonidYouTubeSearchOutput = {
  videos?: MonidYouTubeVideo[];
  results?: MonidYouTubeVideo[];
  items?: MonidYouTubeVideo[];
};

type MonidYouTubeTranscriptOutput = {
  videoId?: string;
  language?: string;
  text?: string;
  segments?: Array<{ text?: string }>;
};

type MonidWebSearchOutput = {
  results?: Array<{
    url?: string;
    title?: string;
    snippet?: string;
    description?: string;
  }>;
};

type MonidFetchOutput = {
  results?: Array<{
    url?: string;
    title?: string;
    text?: string;
  }>;
  errors?: Array<{
    url?: string;
    code?: string;
  }>;
};

export type MonidClientOptions = {
  apiKey: string;
  fetchImpl?: typeof fetch;
  maxChars?: number;
};

export type MonidClient = {
  searchYouTube: (query: string, limit?: number) => Promise<MonidYouTubeVideo[]>;
  getYouTubeTranscript: (videoUrl: string, language?: string) => Promise<string>;
  searchWeb: (query: string, limit?: number) => Promise<SearchResult[]>;
  fetchPage: (url: string) => Promise<ScrapeResult>;
};

export type MonidVideoFinderOptions = MonidClientOptions & {
  limit?: number;
  maxTranscriptAttempts?: number;
};

export type MonidVideoFinder = (
  context: StepVideoContext | string,
) => Promise<StepVideoMatch[]>;

const DEFAULT_MAX_CHARS = 8000;
const DEFAULT_VIDEO_LIMIT = 8;
const DEFAULT_MAX_VIDEOS = 2;
const DEFAULT_TRANSCRIPT_ATTEMPTS = 4;
const MAX_MONID_QUERY_LENGTH = 200;
const MONID_QUERY_SUFFIX = "how to check";
const ERROR_CODE_PATTERN = /\b([A-Z]{1,2}\d{1,2})\b/;
const VIDEO_STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "when",
  "what",
  "from",
  "into",
  "your",
  "you",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "not",
  "but",
  "how",
  "why",
  "can",
  "could",
  "should",
  "would",
  "my",
  "is",
  "it",
  "on",
  "in",
  "to",
  "of",
  "at",
  "a",
  "an",
  "or",
  "i",
  "me",
  "we",
  "fix",
  "repair",
  "guide",
  "tutorial",
  "video",
  "youtube",
  "does",
  "did",
  "do",
  "done",
  "after",
  "before",
  "then",
  "than",
  "while",
  "watch",
  "see",
  "look",
  "check",
  "checking",
  "try",
  "tried",
  "using",
  "use",
  "yes",
  "no",
  "ok",
  "okay",
  "change",
  "changed",
  "symptom",
  "compare",
  "device",
  "behaves",
  "behaved",
  "started",
  "last",
  "step",
  "now",
]);

async function runMonid<T>({
  apiKey,
  fetchImpl = fetch,
  provider,
  endpoint,
  input,
  maxCost = 0,
}: {
  apiKey: string;
  fetchImpl?: typeof fetch;
  provider: string;
  endpoint: string;
  input: unknown;
  maxCost?: number;
}): Promise<T> {
  if (!apiKey) {
    throw new Error("MONID_API_KEY is not configured");
  }

  const response = await fetchImpl(MONID_RUN_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ provider, endpoint, input, maxCost }),
  });

  const payload = (await response
    .json()
    .catch(() => null)) as MonidRunResponse<T> | null;
  const providerStatus = payload?.providerResponse?.httpStatus ?? 0;

  if (
    !response.ok ||
    providerStatus >= 400 ||
    payload?.status !== "COMPLETED"
  ) {
    const providerError = payload?.providerResponse?.error
      ? `: ${JSON.stringify(payload.providerResponse.error)}`
      : "";
    const detail = payload?.message ?? payload?.errorCode ?? providerError;
    throw new Error(
      `Monid ${provider} ${endpoint} failed (${response.status}${providerStatus ? `, provider ${providerStatus}` : ""})${detail ? `: ${detail}` : ""}`,
    );
  }

  return payload.output as T;
}

function youtubeVideoId(videoUrl: string): string {
  try {
    const parsed = new URL(videoUrl);
    if (parsed.hostname === "youtu.be") {
      return parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    }
    if (parsed.pathname.startsWith("/watch")) {
      return parsed.searchParams.get("v") ?? "";
    }
    if (
      parsed.pathname.startsWith("/shorts/") ||
      parsed.pathname.startsWith("/embed/") ||
      parsed.pathname.startsWith("/live/")
    ) {
      return parsed.pathname.split("/").filter(Boolean)[1] ?? "";
    }
  } catch {
    // Fall back to treating the input as a bare video id.
  }
  return /^[A-Za-z0-9_-]{6,}$/.test(videoUrl) ? videoUrl : "";
}

function isInputValidationError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\(400|provider 400|\(422|provider 422/.test(message);
}

function parseVideoUrlForResult(video: MonidYouTubeVideo): string {
  const rawUrl =
    video.url?.trim() ||
    (video.id?.trim()
      ? `https://www.youtube.com/watch?v=${video.id.trim()}`
      : "");
  if (!rawUrl) return "";
  const parsed = parseVideoUrl(rawUrl);
  return parsed?.provider === "youtube" ? parsed.canonicalUrl : "";
}

function channelName(video: MonidYouTubeVideo): string {
  if (typeof video.channel === "string") return video.channel.trim();
  if (video.channel?.name) return video.channel.name.trim();
  if (video.channel?.handle) return video.channel.handle.trim();
  if (video.author?.name) return video.author.name.trim();
  if (video.author?.handle) return video.author.handle.trim();
  return "";
}

export function createMonidClient({
  apiKey,
  fetchImpl = fetch,
  maxChars = DEFAULT_MAX_CHARS,
}: MonidClientOptions): MonidClient {
  const run = <T>(
    provider: string,
    endpoint: string,
    input: unknown,
  ): Promise<T> =>
    runMonid<T>({
      apiKey,
      fetchImpl,
      provider,
      endpoint,
      input,
      maxCost: 0,
    });

  return {
    async searchYouTube(query, limit = DEFAULT_VIDEO_LIMIT) {
      const output = await run<MonidYouTubeSearchOutput>(
        "sft",
        MONID_YOUTUBE_SEARCH_ENDPOINT,
        { body: { query, limit } },
      );
      const raw = output?.videos ?? output?.results ?? output?.items ?? [];
      return Array.isArray(raw) ? raw : [];
    },

    async getYouTubeTranscript(videoUrl, language = "en") {
      const id = youtubeVideoId(videoUrl);
      const attempts: Array<Record<string, string>> = [
        { video: videoUrl, language },
        ...(id && id !== videoUrl ? [{ video: id, language }] : []),
      ];

      let lastError: unknown;
      for (const body of attempts) {
        try {
          const output = await run<MonidYouTubeTranscriptOutput>(
            "sft",
            MONID_YOUTUBE_TRANSCRIPT_ENDPOINT,
            { body },
          );
          const text =
            typeof output?.text === "string" && output.text.trim()
              ? output.text
              : Array.isArray(output?.segments)
                ? output.segments
                    .map((segment) => segment.text ?? "")
                    .filter(Boolean)
                    .join(" ")
                : "";
          if (!text.trim()) {
            throw new Error("Monid transcript returned no text");
          }
          return text;
        } catch (error) {
          lastError = error;
          if (!isInputValidationError(error)) throw error;
        }
      }
      throw lastError;
    },

    async searchWeb(query, limit = 5) {
      const output = await run<MonidWebSearchOutput>(
        "tinyfish",
        MONID_WEB_SEARCH_ENDPOINT,
        {
          queryParams: {
            query,
            purpose:
              "Find official repair manuals and service documentation for a home appliance symptom",
            language: "en",
            page: 0,
          },
        },
      );
      const seen = new Set<string>();
      const results: SearchResult[] = [];
      for (const item of output?.results ?? []) {
        const url = item.url?.trim() ?? "";
        if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
        seen.add(url);
        results.push({
          url,
          title: item.title?.trim() ?? "",
          ...(item.snippet?.trim()
            ? { description: item.snippet.trim() }
            : item.description?.trim()
              ? { description: item.description.trim() }
              : {}),
        });
        if (results.length >= limit) break;
      }
      return results;
    },

    async fetchPage(url) {
      const output = await run<MonidFetchOutput>(
        "tinyfish",
        MONID_PAGE_FETCH_ENDPOINT,
        { body: { urls: [url], format: "markdown" } },
      );
      const result = output?.results?.[0];
      const text = typeof result?.text === "string" ? result.text : "";
      if (!text.trim()) {
        const error = output?.errors?.[0];
        throw new Error(
          `Monid fetch returned no content for ${url}${error?.code ? ` (${error.code})` : ""}`,
        );
      }
      const heading = text.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? "";
      return {
        url: result?.url?.trim() || url,
        title: result?.title?.trim() || heading,
        markdown: text.slice(0, maxChars),
      };
    },
  };
}

function normalizeStepVideoContext(
  input: StepVideoContext | string,
): StepVideoContext {
  return typeof input === "string" ? { symptom: input, question: "" } : input;
}

function tokenizeText(text: string): string[] {
  const errorCode = text.match(ERROR_CODE_PATTERN)?.[1]?.toLowerCase();
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (token) =>
        token.length >= 2 &&
        token !== errorCode &&
        !VIDEO_STOP_WORDS.has(token),
    );
}

function tokenizeSymptom(symptom: string): string[] {
  return tokenizeText(symptom);
}

function stepQuestionText(context: StepVideoContext): string {
  return [context.question, context.instruction ?? ""]
    .filter(Boolean)
    .join(" ");
}

function tokenizeQuestion(context: StepVideoContext): string[] {
  return Array.from(new Set(tokenizeText(context.question)));
}

function tokenizeInstruction(context: StepVideoContext): string[] {
  return Array.from(new Set(tokenizeText(context.instruction ?? "")));
}

function tokenizeStepQuestion(context: StepVideoContext): string[] {
  return Array.from(new Set(tokenizeText(stepQuestionText(context))));
}

function tokenMatches(token: string, text: string): boolean {
  if (token === "ac") {
    return /\b(?:ac|a\/c|air conditioner|air conditioning)\b/i.test(text);
  }
  const variants = new Set([token]);
  if (token.endsWith("ing") && token.length > 4) {
    variants.add(token.slice(0, -3));
  }
  if (token.endsWith("ers") && token.length > 4) {
    variants.add(token.slice(0, -3));
  }
  if (token.endsWith("es") && token.length > 3) {
    variants.add(token.slice(0, -2));
  }
  if (token.endsWith("s") && token.length > 3) {
    variants.add(token.slice(0, -1));
  }
  if (token.endsWith("ly") && token.length > 5) {
    variants.add(token.slice(0, -2));
  }
  if (token.endsWith("ed") && token.length > 4) {
    variants.add(token.slice(0, -2));
    if (/(?:ped|ged|ned|ted|med)$/.test(token)) {
      variants.add(token.slice(0, -3));
    }
  }
  return [...variants].some(
    (variant) => variant.length >= 3 && text.includes(variant),
  );
}

function tokensOverlap(a: string, b: string): boolean {
  return a === b || a.startsWith(b) || b.startsWith(a);
}

function truncateAtWord(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const sliced = text.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace > 0 ? sliced.slice(0, lastSpace) : sliced).trimEnd();
}

export function buildMonidVideoQuery(
  input: StepVideoContext | string,
): string {
  const context = normalizeStepVideoContext(input);
  const maxBaseLength =
    MAX_MONID_QUERY_LENGTH - MONID_QUERY_SUFFIX.length - 1;
  const slots = context.question
    ? [
        { text: context.symptom, maxLength: 40 },
        { text: context.instruction ?? "", maxLength: 96 },
        { text: context.question, maxLength: 48 },
        { text: context.previousAnswer?.answer ?? "", maxLength: 48 },
        { text: context.previousAnswer?.question ?? "", maxLength: 48 },
      ]
    : [{ text: context.symptom, maxLength: maxBaseLength }];

  const queryParts: string[] = [];
  let length = 0;
  for (const slot of slots) {
    const part = slot.text.replace(/\s+/g, " ").trim();
    if (!part) continue;
    const separator = queryParts.length > 0 ? 1 : 0;
    const remaining = maxBaseLength - length - separator;
    if (remaining <= 0) break;
    const allowed = Math.min(slot.maxLength, remaining);
    const fitted = truncateAtWord(part, allowed);
    if (!fitted) {
      if (allowed === remaining) break;
      continue;
    }
    queryParts.push(fitted);
    length += separator + fitted.length;
    if (fitted.length < part.length && allowed === remaining) break;
  }

  const base = queryParts.join(" ");
  return base ? `${base} ${MONID_QUERY_SUFFIX}` : MONID_QUERY_SUFFIX;
}

export function rankMonidVideos(
  videos: MonidYouTubeVideo[],
  input: StepVideoContext | string,
): MonidYouTubeVideo[] {
  const context = normalizeStepVideoContext(input);
  const errorCode =
    context.symptom.match(ERROR_CODE_PATTERN)?.[1]?.toLowerCase() ?? null;
  const symptomTokens = tokenizeSymptom(context.symptom);
  const questionTokens = tokenizeQuestion(context);
  const instructionTokens = tokenizeInstruction(context);
  const excluded = new Set(
    (context.excludeUrls ?? []).map(
      (url) => parseVideoUrl(url)?.canonicalUrl ?? url,
    ),
  );
  const scored: Array<{ video: MonidYouTubeVideo; score: number }> = [];

  for (const video of videos) {
    const url = parseVideoUrlForResult(video);
    if (!url || excluded.has(url)) continue;
    const title = (video.title ?? "").toLowerCase();
    if (/#shorts\b/i.test(title)) continue;
    const duration =
      typeof video.durationSeconds === "number"
        ? video.durationSeconds
        : null;
    if (duration !== null && (duration < 25 || duration > 1200)) continue;

    const haystack = `${title} ${(video.text ?? "").toLowerCase()}`;
    let score = 0;
    if (errorCode) {
      if (new RegExp(`\\b${errorCode}\\b`, "i").test(haystack)) {
        score += 12;
      } else {
        score -= 4;
      }
    }
    for (const token of instructionTokens) {
      if (tokenMatches(token, haystack)) score += 5;
    }
    for (const token of questionTokens) {
      if (tokenMatches(token, haystack)) score += 3;
    }
    for (const token of symptomTokens) {
      if (tokenMatches(token, haystack)) score += 2;
    }
    if (/\b(?:fix|repair|how to|troubleshoot|error|reset)\b/.test(title)) {
      score += 1;
    }
    if (duration !== null && duration >= 45 && duration <= 600) {
      score += 1;
    }
    scored.push({ video, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.video);
}

export function isTranscriptRelevant(
  transcript: string,
  input: StepVideoContext | string,
): boolean {
  const text = transcript.toLowerCase();
  if (!text.trim()) return false;
  const context = normalizeStepVideoContext(input);
  const errorCode =
    context.symptom.match(ERROR_CODE_PATTERN)?.[1]?.toLowerCase() ?? null;
  if (errorCode && !new RegExp(`\\b${errorCode}\\b`, "i").test(text)) {
    return false;
  }

  const symptomTokens = tokenizeSymptom(context.symptom);
  const instructionTokens = tokenizeInstruction(context);
  const stepTokens = tokenizeStepQuestion(context);

  if (instructionTokens.length > 0) {
    const requiredInstruction = Math.min(2, instructionTokens.length);
    const instructionMatches = instructionTokens.filter((token) =>
      tokenMatches(token, text),
    ).length;
    if (instructionMatches < requiredInstruction) return false;
  }

  if (stepTokens.length > 0) {
    const required = Math.min(2, stepTokens.length);
    const stepMatches = stepTokens.filter((token) =>
      tokenMatches(token, text),
    ).length;
    if (stepMatches < required) return false;

    const specificTokens = stepTokens.filter(
      (token) =>
        !symptomTokens.some((symptomToken) =>
          tokensOverlap(token, symptomToken),
        ),
    );
    if (specificTokens.length > 0) {
      const specificMatches = specificTokens.filter((token) =>
        tokenMatches(token, text),
      ).length;
      if (specificMatches === 0) return false;
    }
  }

  if (symptomTokens.length > 0) {
    const symptomMatches = symptomTokens.filter((token) =>
      tokenMatches(token, text),
    ).length;
    if (symptomMatches === 0) return false;
  }

  return true;
}

function shortQuestion(question: string): string {
  const clean = question.replace(/\s+/g, " ").trim();
  if (clean.length <= 80) return clean;
  return `${clean.slice(0, 79).trimEnd()}…`;
}

export function createMonidVideoFinder({
  apiKey,
  fetchImpl = fetch,
  limit = DEFAULT_VIDEO_LIMIT,
  maxVideos = DEFAULT_MAX_VIDEOS,
  maxTranscriptAttempts = DEFAULT_TRANSCRIPT_ATTEMPTS,
}: MonidVideoFinderOptions & { maxVideos?: number }): MonidVideoFinder {
  const client = createMonidClient({ apiKey, fetchImpl });
  const targetCount = Math.max(1, maxVideos);

  return async function findVideoGuides(input) {
    const context = normalizeStepVideoContext(input);
    const videos = await client.searchYouTube(
      buildMonidVideoQuery(context),
      limit,
    );
    const candidates = rankMonidVideos(videos, context).slice(
      0,
      maxTranscriptAttempts,
    );
    const results: StepVideoMatch[] = [];
    const seen = new Set<string>();

    for (const video of candidates) {
      if (results.length >= targetCount) break;
      const url = parseVideoUrlForResult(video);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      try {
        const transcript = await client.getYouTubeTranscript(url, "en");
        if (!isTranscriptRelevant(transcript, context)) continue;
        const title = video.title?.trim() || "Video walkthrough";
        const channel = channelName(video);
        const question = context.question.replace(/\s+/g, " ").trim();
        const note = question
          ? `For: “${shortQuestion(question)}” · Transcript verified via Monid${channel ? ` · ${channel}` : ""}.`
          : `Transcript verified via Monid${channel ? ` · ${channel}` : ""}.`;
        results.push({
          title: title.slice(0, 120),
          url,
          note,
          transcript,
        });
      } catch {
        // Try the next ranked candidate if a transcript is missing or fails.
      }
    }

    return results;
  };
}
