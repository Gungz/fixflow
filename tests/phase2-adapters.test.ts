import { describe, expect, it, vi } from "vitest";
import {
  FIRECRAWL_SCRAPE_ENDPOINT,
  FIRECRAWL_SEARCH_ENDPOINT,
  createFirecrawlScraper,
  createFirecrawlSearcher,
} from "@/lib/firecrawl";
import { createNebiusClient } from "@/lib/nebius";

function fakeFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
) {
  return vi.fn(handler) as unknown as typeof fetch;
}

describe("Phase 2 — Firecrawl adapter (T7)", () => {
  it("scrapes a URL to markdown via Firecrawl v2", async () => {
    const fetchImpl = fakeFetch(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            markdown: "# Daikin E4\nCheck the outdoor unit.",
            metadata: {
              title: "Daikin Manual",
              sourceURL: "https://example.com/manual",
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const scrape = createFirecrawlScraper({
      apiKey: "test-firecrawl-key",
      fetchImpl,
    });
    const result = await scrape("https://example.com/manual");

    const mock = vi.mocked(fetchImpl);
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(FIRECRAWL_SCRAPE_ENDPOINT);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-firecrawl-key",
    );
    expect(JSON.parse(String(init.body))).toMatchObject({
      url: "https://example.com/manual",
      formats: ["markdown"],
      onlyMainContent: true,
    });
    expect(result).toEqual({
      url: "https://example.com/manual",
      title: "Daikin Manual",
      markdown: "# Daikin E4\nCheck the outdoor unit.",
    });
  });

  it("throws a clear error when the API key is missing", async () => {
    const scrape = createFirecrawlScraper({
      apiKey: "",
      fetchImpl: fakeFetch(async () => new Response("{}")),
    });
    await expect(scrape("https://example.com")).rejects.toThrow(
      /FIRECRAWL_API_KEY/,
    );
  });

  it("throws on a non-ok response", async () => {
    const scrape = createFirecrawlScraper({
      apiKey: "test-key",
      fetchImpl: fakeFetch(async () => new Response("upstream down", { status: 502 })),
    });
    await expect(scrape("https://example.com")).rejects.toThrow(
      /Firecrawl scrape failed \(502\)/,
    );
  });

  it("throws when Firecrawl reports success false", async () => {
    const scrape = createFirecrawlScraper({
      apiKey: "test-key",
      fetchImpl: fakeFetch(async () =>
        new Response(
          JSON.stringify({ success: false, error: "blocked by robots" }),
          { status: 200 },
        ),
      ),
    });
    await expect(scrape("https://example.com")).rejects.toThrow(
      /blocked by robots/,
    );
  });

  it("truncates long markdown", async () => {
    const long = "x".repeat(200);
    const scrape = createFirecrawlScraper({
      apiKey: "test-key",
      maxChars: 50,
      fetchImpl: fakeFetch(async () =>
        new Response(
          JSON.stringify({ success: true, data: { markdown: long } }),
          { status: 200 },
        ),
      ),
    });
    const result = await scrape("https://example.com");
    expect(result.markdown).toHaveLength(50);
  });

  it("searches repair sources via Firecrawl v2 and parses web results", async () => {
    const fetchImpl = fakeFetch(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            web: [
              {
                url: "https://example.com/service-manual.pdf",
                title: "Service Manual",
                description: "E4 troubleshooting table",
              },
              {
                url: "https://example.com/service-manual.pdf",
                title: "Duplicate",
              },
              {
                url: "https://example.com/error-codes",
                title: "Error codes",
              },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const search = createFirecrawlSearcher({
      apiKey: "test-firecrawl-key",
      limit: 2,
      fetchImpl,
    });

    const results = await search("Daikin AC blinking E4 error code", {
      categories: ["pdf"],
    });

    const mock = vi.mocked(fetchImpl);
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(FIRECRAWL_SEARCH_ENDPOINT);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-firecrawl-key",
    );
    expect(JSON.parse(String(init.body))).toEqual({
      query: "Daikin AC blinking E4 error code",
      limit: 2,
      sources: ["web"],
      categories: ["pdf"],
    });
    expect(results).toEqual([
      {
        url: "https://example.com/service-manual.pdf",
        title: "Service Manual",
        description: "E4 troubleshooting table",
      },
      {
        url: "https://example.com/error-codes",
        title: "Error codes",
      },
    ]);
  });

  it("surfaces Firecrawl search failures clearly", async () => {
    const noKey = createFirecrawlSearcher({
      apiKey: "",
      fetchImpl: fakeFetch(async () => new Response("{}")),
    });
    await expect(noKey("Daikin E4")).rejects.toThrow(/FIRECRAWL_API_KEY/);

    const failed = createFirecrawlSearcher({
      apiKey: "test-key",
      fetchImpl: fakeFetch(async () => new Response("down", { status: 502 })),
    });
    await expect(failed("Daikin E4")).rejects.toThrow(
      /Firecrawl search failed \(502\)/,
    );

    const rejected = createFirecrawlSearcher({
      apiKey: "test-key",
      fetchImpl: fakeFetch(async () =>
        new Response(
          JSON.stringify({ success: false, error: "rate limited" }),
          { status: 200 },
        ),
      ),
    });
    await expect(rejected("Daikin E4")).rejects.toThrow(/rate limited/);
  });
});

describe("Phase 2 — Nebius adapter", () => {
  it("streams OpenUI Lang tokens from an OpenAI-compatible endpoint", async () => {
    const tokens = [
      "root = Board([safety])\n",
      'safety = SafetyBanner("safe", "Check power.")',
    ];
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const token of tokens) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ choices: [{ delta: { content: token } }] })}\n\n`,
            ),
          );
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    const fetchImpl = fakeFetch(
      async () =>
        new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
    );

    const client = createNebiusClient({
      apiKey: "test-nebius-key",
      baseURL: "https://api.tokenfactory.nebius.com/v1/",
      model: "test-model",
      fetchImpl,
    });
    const partials: string[] = [];
    const markup = await client.generateBoard({
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "Daikin E4" },
      ],
      onToken: (partial) => {
        partials.push(partial);
      },
    });

    expect(markup).toBe(tokens.join(""));
    expect(partials).toEqual([tokens[0], tokens.join("")]);

    const mock = vi.mocked(fetchImpl);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://api.tokenfactory.nebius.com/v1/chat/completions",
    );
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-nebius-key",
    );
    const requestBody = JSON.parse(String(init.body));
    expect(requestBody).toMatchObject({ model: "test-model", stream: true });
    expect(requestBody.messages[0]).toEqual({
      role: "system",
      content: "sys",
    });
  });

  it("throws when the API key is missing and defaults the model when unset", async () => {
    const noKey = createNebiusClient({
      apiKey: "",
      model: "test-model",
      fetchImpl: fakeFetch(async () => new Response("{}")),
    });
    await expect(noKey.generateBoard({ messages: [] })).rejects.toThrow(
      /NEBIUS_API_KEY/,
    );

    const validBoard = `root = Board([safety])
safety = SafetyBanner("safe", "Check power.")`;
    let call = 0;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      call += 1;
      const body = JSON.parse(String(init?.body));
      if (body.stream === false) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: validBoard } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("data: [DONE]\n\n");
    });
    const defaultModel = createNebiusClient({
      apiKey: "test-key",
      model: "",
      fetchImpl,
    });
    const markup = await defaultModel.generateBoard({ messages: [] });
    expect(markup).toBe(validBoard);
    expect(call).toBe(2);

    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const requestBody = JSON.parse(String(init.body));
    expect(requestBody).toMatchObject({
      model: "zai-org/GLM-5.3-Flash",
      stream: true,
    });
  });

  it("falls back to a non-streaming request when the stream is invalid", async () => {
    const validBoard = `root = Board([safety])
safety = SafetyBanner("safe", "Check power.")`;
    const fetchImpl = fakeFetch(async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      if (body.stream === false) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: validBoard } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: "Unplug the router." } }],
        })}\n\ndata: [DONE]\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    });
    const client = createNebiusClient({
      apiKey: "test-key",
      model: "test-model",
      fetchImpl,
    });

    const markup = await client.generateBoard({ messages: [] });

    expect(markup).toBe(validBoard);
    expect(vi.mocked(fetchImpl)).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(
      String((vi.mocked(fetchImpl).mock.calls[1] as unknown as [string, RequestInit])[1].body),
    );
    expect(secondBody).toMatchObject({ stream: false });
  });

  it("requests a non-streaming JSON verification plan", async () => {
    const fetchImpl = fakeFetch(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"needed":true,"label":"Fuse rating","code":"print(15)"}',
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const client = createNebiusClient({
      apiKey: "test-key",
      model: "test-model",
      fetchImpl,
    });

    const raw = await client.generateVerificationPlan({
      messages: [{ role: "user", content: "plan" }],
    });

    expect(raw).toContain('"needed":true');
    const [, init] = vi.mocked(fetchImpl).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: "test-model",
      stream: false,
    });
  });

  it("throws on a non-ok response", async () => {
    const client = createNebiusClient({
      apiKey: "test-key",
      model: "test-model",
      fetchImpl: fakeFetch(async () => new Response("bad key", { status: 401 })),
    });
    await expect(client.generateBoard({ messages: [] })).rejects.toThrow(
      /Nebius request failed \(401\)/,
    );
  });
});
