export const FIRECRAWL_SCRAPE_ENDPOINT =
  "https://api.firecrawl.dev/v2/scrape";

export type ScrapeResult = {
  url: string;
  title: string;
  markdown: string;
};

export type FirecrawlScraperOptions = {
  apiKey: string;
  fetchImpl?: typeof fetch;
  maxChars?: number;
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

const DEFAULT_MAX_CHARS = 8000;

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
