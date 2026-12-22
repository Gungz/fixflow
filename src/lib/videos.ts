export type VideoGuideRef = {
  title: string;
  url: string;
  note?: string;
};

export type StepVideoContext = {
  symptom: string;
  question: string;
  instruction?: string;
  previousAnswer?: { question: string; answer: string };
  excludeUrls?: string[];
};

export type StepVideoMatch = VideoGuideRef & {
  transcript: string;
};

export type StepVideoFinder = (
  context: StepVideoContext,
) => Promise<StepVideoMatch[]>;

export type ParsedVideo = {
  provider: "youtube" | "vimeo" | "direct" | "link";
  canonicalUrl: string;
  embedUrl?: string;
  providerLabel: string;
};

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);
const VIDEO_EXTENSION_PATTERN = /\.(mp4|webm|ogg|ogv|mov|m4v)(?:$|[?#])/i;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}]+$/;

export function parseVideoUrl(raw: string): ParsedVideo | null {
  const trimmed = raw.trim().replace(TRAILING_PUNCTUATION, "");
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  if (YOUTUBE_HOSTS.has(host)) {
    let id = "";
    if (host === "youtu.be") {
      id = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    } else if (parsed.pathname.startsWith("/watch")) {
      id = parsed.searchParams.get("v") ?? "";
    } else if (
      parsed.pathname.startsWith("/shorts/") ||
      parsed.pathname.startsWith("/embed/") ||
      parsed.pathname.startsWith("/live/")
    ) {
      id = parsed.pathname.split("/").filter(Boolean)[1] ?? "";
    }

    if (/^[A-Za-z0-9_-]{6,}$/.test(id)) {
      return {
        provider: "youtube",
        canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
        providerLabel: "YouTube",
      };
    }
  }

  if (VIMEO_HOSTS.has(host)) {
    const id = parsed.pathname
      .split("/")
      .filter(Boolean)
      .find((segment) => /^\d+$/.test(segment));
    if (id) {
      return {
        provider: "vimeo",
        canonicalUrl: `https://vimeo.com/${id}`,
        embedUrl: `https://player.vimeo.com/video/${id}`,
        providerLabel: "Vimeo",
      };
    }
  }

  if (VIDEO_EXTENSION_PATTERN.test(parsed.pathname)) {
    return {
      provider: "direct",
      canonicalUrl: parsed.toString(),
      providerLabel: "Video",
    };
  }

  return {
    provider: "link",
    canonicalUrl: parsed.toString(),
    providerLabel: host.replace(/^www\./, ""),
  };
}

export function isVideoUrl(raw: string): boolean {
  const parsed = parseVideoUrl(raw);
  return (
    parsed !== null &&
    (parsed.provider === "youtube" ||
      parsed.provider === "vimeo" ||
      parsed.provider === "direct")
  );
}

export function extractVideoLinks(text: string): VideoGuideRef[] {
  const results: VideoGuideRef[] = [];
  const seen = new Set<string>();

  const add = (rawUrl: string, title?: string) => {
    const parsed = parseVideoUrl(rawUrl);
    if (!parsed || parsed.provider === "link") return;
    if (seen.has(parsed.canonicalUrl)) return;
    seen.add(parsed.canonicalUrl);
    const cleanTitle = title?.replace(/\s+/g, " ").trim();
    results.push({
      title:
        cleanTitle && cleanTitle.length > 0
          ? cleanTitle.slice(0, 120)
          : "Video guide",
      url: parsed.canonicalUrl,
    });
  };

  const markdownLink = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = markdownLink.exec(text)) !== null) {
    add(match[2], match[1]);
  }

  const bareUrl = /https?:\/\/[^\s<>"')\]]+/gi;
  while ((match = bareUrl.exec(text)) !== null) {
    add(match[0]);
  }

  return results.slice(0, 2);
}

const CURATED_VIDEO_GUIDES: Array<{ pattern: RegExp; video: VideoGuideRef }> = [
  {
    pattern:
      /\b(?:daikin\b.*\bE4\b|\bE4\b.*\bdaikin\b|\b(?:ac|air\s*con(?:ditioner)?)\b.*\bE4\b|\bE4\b.*\b(?:ac|air\s*con(?:ditioner)?)\b)/i,
    video: {
      title: "E4 error on an air conditioner: meaning & quick fix",
      url: "https://www.youtube.com/watch?v=VNDfZEKwbAE",
      note: "General E4 overview. Never open the outdoor unit — it holds high voltage and refrigerant.",
    },
  },
  {
    pattern:
      /\b(?:lamp|light|bulb|fixture)\b.*\b(?:flicker|flickers|flickering|blink|blinking|flash|flashing)\b|\b(?:flicker|flickers|flickering|blink|blinking|flash|flashing)\b.*\b(?:lamp|light|bulb|fixture)\b/i,
    video: {
      title: "How to fix a flickering light fixture (DIY)",
      url: "https://www.youtube.com/watch?v=nIQyVf7zzmw",
      note: "Switch off the power before checking the bulb, socket, or switch.",
    },
  },
];

export function findCuratedVideo(symptom: string): VideoGuideRef | null {
  for (const entry of CURATED_VIDEO_GUIDES) {
    if (entry.pattern.test(symptom)) return entry.video;
  }
  return null;
}
