export const FIRECRAWL_SCRAPE_ENDPOINT =
  "https://api.firecrawl.dev/v2/scrape";
export const FIRECRAWL_SEARCH_ENDPOINT =
  "https://api.firecrawl.dev/v2/search";

export type ScrapeResult = {
  url: string;
  title: string;
  markdown: string;
};

export type SearchResult = {
  url: string;
  title: string;
  description?: string;
};

export type FirecrawlScraperOptions = {
  apiKey: string;
  fetchImpl?: typeof fetch;
  maxChars?: number;
};

export type FirecrawlSearcherOptions = {
  apiKey: string;
  fetchImpl?: typeof fetch;
  limit?: number;
};

export type SearchOptions = {
  categories?: string[];
};

type FirecrawlResponse = {
  success?: boolean;
  data?: {
    markdown?: string;
    metadata?: {
      title?: string;
      sourceURL?: string;
    };
  };
  error?: string;
};

type RawSearchItem = {
  url?: string;
  title?: string;
  description?: string;
};

type FirecrawlSearchResponse = {
  success?: boolean;
  data?:
    | {
        web?: RawSearchItem[];
      }
    | RawSearchItem[];
  error?: string;
};

const DEFAULT_MAX_CHARS = 8000;
const DEFAULT_SEARCH_LIMIT = 5;

export function createFirecrawlScraper({
  apiKey,
  fetchImpl = fetch,
  maxChars = DEFAULT_MAX_CHARS,
}: FirecrawlScraperOptions) {
  return async function scrapeUrl(url: string): Promise<ScrapeResult> {
    if (!apiKey) {
      throw new Error("FIRECRAWL_API_KEY is not configured");
    }

    const response = await fetchImpl(FIRECRAWL_SCRAPE_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url,
        formats: ["markdown"],
        onlyMainContent: true,
      }),
    });

    if (!response.ok) {
      throw new Error(`Firecrawl scrape failed (${response.status})`);
    }

    const payload = (await response.json()) as FirecrawlResponse;
    if (payload.success === false) {
      throw new Error(
        `Firecrawl scrape failed${payload.error ? `: ${payload.error}` : ""}`,
      );
    }
    const markdown = payload.data?.markdown ?? "";
    return {
      url: payload.data?.metadata?.sourceURL ?? url,
      title: payload.data?.metadata?.title ?? "",
      markdown: markdown.slice(0, maxChars),
    };
  };
}

export function createFirecrawlSearcher({
  apiKey,
  fetchImpl = fetch,
  limit = DEFAULT_SEARCH_LIMIT,
}: FirecrawlSearcherOptions) {
  return async function searchSources(
    query: string,
    options: SearchOptions = {},
  ): Promise<SearchResult[]> {
    if (!apiKey) {
      throw new Error("FIRECRAWL_API_KEY is not configured");
    }

    const body: Record<string, unknown> = {
      query,
      limit,
      sources: ["web"],
    };
    if (options.categories?.length) {
      body.categories = options.categories;
    }

    const response = await fetchImpl(FIRECRAWL_SEARCH_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`Firecrawl search failed (${response.status})`);
    }

    const payload = (await response.json()) as FirecrawlSearchResponse;
    if (payload.success === false) {
      throw new Error(
        `Firecrawl search failed${payload.error ? `: ${payload.error}` : ""}`,
      );
    }

    const raw = Array.isArray(payload.data)
      ? payload.data
      : (payload.data?.web ?? []);

    const seen = new Set<string>();
    const results: SearchResult[] = [];
    for (const item of raw) {
      const url = item.url?.trim() ?? "";
      if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      results.push({
        url,
        title: item.title?.trim() ?? "",
        ...(item.description?.trim()
          ? { description: item.description.trim() }
          : {}),
      });
      if (results.length >= limit) break;
    }
    return results;
  };
}
