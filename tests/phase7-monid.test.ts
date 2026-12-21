import { describe, expect, it, vi } from "vitest";
import {
  MONID_RUN_ENDPOINT,
  buildMonidVideoQuery,
  createMonidClient,
  createMonidVideoFinder,
  isTranscriptRelevant,
  rankMonidVideos,
} from "@/lib/monid";
import { runTurn } from "@/lib/orchestrator";

function fakeFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
) {
  return vi.fn(handler) as unknown as typeof fetch;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const BOARD = `root = Board([safety, branch])
safety = SafetyBanner("safe", "Check power.")
branch = DiagnosticBranch("Did it reset?", "Yes", "No")`;

describe("Phase 7 — Monid tool gateway", () => {
  it("searches YouTube through Monid's free sft endpoint", async () => {
    const fetchImpl = fakeFetch(async () =>
      jsonResponse({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        output: {
          videos: [
            {
              id: "VNDfZEKwbAE",
              url: "https://www.youtube.com/watch?v=VNDfZEKwbAE",
              title: "Daikin E4 fix",
              channel: { name: "HVAC Tips" },
              durationSeconds: 240,
              text: "How to reset a Daikin AC blinking E4.",
            },
          ],
        },
      }),
    );

    const client = createMonidClient({
      apiKey: "test-monid-key",
      fetchImpl,
    });
    const videos = await client.searchYouTube("Daikin AC blinking E4", 5);

    const mock = vi.mocked(fetchImpl);
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(MONID_RUN_ENDPOINT);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-monid-key",
    );
    expect(JSON.parse(String(init.body))).toEqual({
      provider: "sft",
      endpoint: "/free/youtube/search",
      input: { body: { query: "Daikin AC blinking E4", limit: 5 } },
      maxCost: 0,
    });
    expect(videos[0]).toMatchObject({
      id: "VNDfZEKwbAE",
      title: "Daikin E4 fix",
    });
  });

  it("reads a YouTube transcript and joins timed segments when text is absent", async () => {
    const fetchImpl = fakeFetch(async () =>
      jsonResponse({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        output: {
          videoId: "VNDfZEKwbAE",
          language: "en",
          segments: [
            { text: "Today we fix the Daikin" },
            { text: "AC blinking E4 error." },
          ],
        },
      }),
    );
    const client = createMonidClient({
      apiKey: "test-monid-key",
      fetchImpl,
    });

    const transcript = await client.getYouTubeTranscript(
      "https://www.youtube.com/watch?v=VNDfZEKwbAE",
    );
    expect(transcript).toBe("Today we fix the Daikin AC blinking E4 error.");

    const [, init] = vi.mocked(fetchImpl).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toEqual({
      provider: "sft",
      endpoint: "/free/youtube/transcript",
      input: {
        body: {
          video: "https://www.youtube.com/watch?v=VNDfZEKwbAE",
          language: "en",
        },
      },
      maxCost: 0,
    });
  });

  it("retries the transcript request with a video id if the provider rejects the URL", async () => {
    const fetchImpl = fakeFetch(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        input: { body: { video?: string } };
      };
      if (body.input.body.video?.startsWith("http")) {
        return jsonResponse(
          {
            status: "COMPLETED",
            providerResponse: { httpStatus: 400 },
            errorCode: "INVALID_INPUT",
          },
          400,
        );
      }
      return jsonResponse({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        output: { text: "Daikin E4 transcript." },
      });
    });
    const client = createMonidClient({
      apiKey: "test-monid-key",
      fetchImpl,
    });

    const transcript = await client.getYouTubeTranscript(
      "https://www.youtube.com/watch?v=VNDfZEKwbAE",
    );
    expect(transcript).toBe("Daikin E4 transcript.");
    expect(vi.mocked(fetchImpl)).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(
      String(
        (vi.mocked(fetchImpl).mock.calls[1] as [string, RequestInit])[1].body,
      ),
    );
    expect(secondBody.input.body).toEqual({
      video: "VNDfZEKwbAE",
      language: "en",
    });
  });

  it("uses Monid's free TinyFish endpoints for web search and page fetch", async () => {
    const fetchImpl = fakeFetch(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        provider: string;
        endpoint: string;
      };
      if (body.endpoint === "/free/search") {
        return jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: {
            results: [
              {
                title: "Daikin Service Manual",
                url: "https://example.com/manual.pdf",
                snippet: "E4 low pressure sensor",
              },
              {
                title: "Duplicate",
                url: "https://example.com/manual.pdf",
                snippet: "duplicate",
              },
            ],
          },
        });
      }
      return jsonResponse({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        output: {
          results: [
            {
              url: "https://example.com/manual.pdf",
              text: "# Service Manual\n| E4 | Low pressure sensor |",
              format: "markdown",
            },
          ],
          errors: [],
        },
      });
    });
    const client = createMonidClient({
      apiKey: "test-monid-key",
      fetchImpl,
    });

    const results = await client.searchWeb("Daikin E4 service manual");
    expect(results).toEqual([
      {
        url: "https://example.com/manual.pdf",
        title: "Daikin Service Manual",
        description: "E4 low pressure sensor",
      },
    ]);
    const searchBody = JSON.parse(
      String(
        (vi.mocked(fetchImpl).mock.calls[0] as [string, RequestInit])[1].body,
      ),
    );
    expect(searchBody.provider).toBe("tinyfish");
    expect(searchBody.endpoint).toBe("/free/search");
    expect(searchBody.input.queryParams.query).toBe("Daikin E4 service manual");

    const page = await client.fetchPage("https://example.com/manual.pdf");
    expect(page).toEqual({
      url: "https://example.com/manual.pdf",
      title: "Service Manual",
      markdown: "# Service Manual\n| E4 | Low pressure sensor |",
    });
    const fetchBody = JSON.parse(
      String(
        (vi.mocked(fetchImpl).mock.calls[1] as [string, RequestInit])[1].body,
      ),
    );
    expect(fetchBody.provider).toBe("tinyfish");
    expect(fetchBody.endpoint).toBe("/free/fetch");
    expect(fetchBody.input.body).toEqual({
      urls: ["https://example.com/manual.pdf"],
      format: "markdown",
    });
  });

  it("throws clear errors for missing keys and provider failures", async () => {
    const noKey = createMonidClient({
      apiKey: "",
      fetchImpl: fakeFetch(async () => jsonResponse({})),
    });
    await expect(noKey.searchYouTube("Daikin E4")).rejects.toThrow(
      /MONID_API_KEY/,
    );

    const providerError = createMonidClient({
      apiKey: "test-key",
      fetchImpl: fakeFetch(async () =>
        jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 429, error: { message: "rate" } },
        }),
      ),
    });
    await expect(providerError.searchYouTube("Daikin E4")).rejects.toThrow(
      /provider 429/,
    );

    const noContent = createMonidClient({
      apiKey: "test-key",
      fetchImpl: fakeFetch(async () =>
        jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: { results: [], errors: [{ code: "bot_blocked" }] },
        }),
      ),
    });
    await expect(
      noContent.fetchPage("https://example.com/blocked"),
    ).rejects.toThrow(/bot_blocked/);
  });

  it("ranks relevant videos and filters shorts and unrelated candidates", () => {
    const ranked = rankMonidVideos(
      [
        {
          id: "short123456",
          title: "Daikin E4 fix #shorts",
          durationSeconds: 30,
        },
        {
          id: "irrelevant12",
          title: "How to bake sourdough bread",
          durationSeconds: 400,
        },
        {
          id: "relevant123",
          title: "Daikin AC E4 error code fix",
          durationSeconds: 300,
          text: "Daikin blinking E4 reset guide",
        },
      ],
      "Daikin AC blinking E4",
    );

    expect(ranked.map((video) => video.id)).toEqual(["relevant123", "irrelevant12"]);
    expect(buildMonidVideoQuery("Daikin AC blinking E4")).toBe(
      "Daikin AC blinking E4 repair guide",
    );
    expect(
      isTranscriptRelevant(
        "In this video we check the Daikin AC blinking E4 fault.",
        "Daikin AC blinking E4",
      ),
    ).toBe(true);
    expect(
      isTranscriptRelevant(
        "This video explains how to bake bread at home.",
        "Daikin AC blinking E4",
      ),
    ).toBe(false);
  });

  it("verifies a candidate transcript through Monid before returning a VideoGuide", async () => {
    const fetchImpl = fakeFetch(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { endpoint: string };
      if (body.endpoint === "/free/youtube/search") {
        return jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: {
            videos: [
              {
                id: "firstVideo1",
                url: "https://www.youtube.com/watch?v=firstVideo1",
                title: "Daikin AC E4 error fix",
                channel: { name: "First Channel" },
                durationSeconds: 300,
              },
              {
                id: "secondVid22",
                url: "https://www.youtube.com/watch?v=secondVid22",
                title: "Daikin E4 repair guide",
                channel: { name: "HVAC Tips" },
                durationSeconds: 260,
              },
            ],
          },
        });
      }
      const transcriptBody = JSON.parse(String(init?.body)) as {
        input: { body: { video: string } };
      };
      if (transcriptBody.input.body.video.includes("firstVideo1")) {
        return jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: { text: "Today we bake bread and talk about ovens." },
        });
      }
      return jsonResponse({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        output: {
          text: "Daikin AC blinking E4 means the low pressure sensor tripped. Reset the breaker and check the outdoor unit.",
        },
      });
    });

    const findVideo = createMonidVideoFinder({
      apiKey: "test-monid-key",
      fetchImpl,
    });
    const video = await findVideo("Daikin AC blinking E4");

    expect(video).toEqual({
      title: "Daikin E4 repair guide",
      url: "https://www.youtube.com/watch?v=secondVid22",
      note: "Transcript verified via Monid · HVAC Tips.",
    });
    expect(vi.mocked(fetchImpl)).toHaveBeenCalledTimes(3);
  });

  it("prefers a Monid-verified video and falls back to curated video on failure", async () => {
    const findVideoGuide = vi.fn(async () => ({
      title: "Monid verified walkthrough",
      url: "https://www.youtube.com/watch?v=abc123XYZ",
      note: "Transcript verified via Monid · HVAC Tips.",
    }));
    const result = await runTurn(
      {
        symptom: "Daikin AC blinking E4",
        safetyLevel: "caution",
        history: [],
      },
      {
        scrapeUrl: vi.fn(),
        findVideoGuide,
        generateBoard: vi.fn(async () => BOARD),
      },
    );

    expect(findVideoGuide).toHaveBeenCalledWith("Daikin AC blinking E4");
    expect(result.video?.url).toBe(
      "https://www.youtube.com/watch?v=abc123XYZ",
    );
    expect(result.markup).toContain("Monid verified walkthrough");

    const failingFinder = vi.fn(async () => {
      throw new Error("Monid down");
    });
    const fallback = await runTurn(
      {
        symptom: "Daikin AC blinking E4",
        safetyLevel: "caution",
        history: [],
      },
      {
        scrapeUrl: vi.fn(),
        findVideoGuide: failingFinder,
        generateBoard: vi.fn(async () => BOARD),
      },
    );
    expect(fallback.video?.url).toBe(
      "https://www.youtube.com/watch?v=VNDfZEKwbAE",
    );
  });

  it("keeps the previously verified video on follow-up branch turns", async () => {
    const existingVideo = {
      title: "Monid verified walkthrough",
      url: "https://www.youtube.com/watch?v=abc123XYZ",
      note: "Transcript verified via Monid · HVAC Tips.",
    };
    const result = await runTurn(
      {
        symptom: "Daikin AC blinking E4",
        safetyLevel: "caution",
        history: [
          { role: "user", text: "Daikin AC blinking E4" },
          { role: "agent", text: "Did it reset?" },
          { role: "user", text: "Yes: Did it reset?" },
        ],
        existingVideo,
      },
      {
        scrapeUrl: vi.fn(),
        generateBoard: vi.fn(async () => BOARD),
      },
    );

    expect(result.video).toEqual(existingVideo);
    expect(result.markup).toContain("Monid verified walkthrough");
    expect(result.markup).not.toContain("VNDfZEKwbAE");
    expect(result.markup.split("\n")[0]).toBe(
      "root = Board([safety, branch, stepVideoGuide])",
    );
  });

  it("does not call Monid video discovery on follow-up branch turns", async () => {
    const findVideoGuide = vi.fn(async () => null);
    await runTurn(
      {
        symptom: "Daikin AC blinking E4",
        safetyLevel: "caution",
        history: [
          { role: "user", text: "Daikin AC blinking E4" },
          { role: "agent", text: "Did it reset?" },
          { role: "user", text: "Yes: Did it reset?" },
        ],
      },
      {
        scrapeUrl: vi.fn(),
        findVideoGuide,
        generateBoard: vi.fn(async () => BOARD),
      },
    );
    expect(findVideoGuide).not.toHaveBeenCalled();
  });
});
