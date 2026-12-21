import { describe, expect, it, vi } from "vitest";
import {
  MONID_RUN_ENDPOINT,
  buildMonidVideoQuery,
  createMonidClient,
  createMonidVideoFinder,
  isTranscriptRelevant,
  rankMonidVideos,
} from "@/lib/monid";
import { extractBranch } from "@/lib/board";
import { applyStepVideo, runTurn } from "@/lib/orchestrator";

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

  it("builds step-aware queries, ranks by the current question, and requires step-relevant transcripts", () => {
    const context = {
      symptom: "My lamp flickers when I switch it on",
      question:
        "Does the lamp flicker when plugged into a different outlet?",
      instruction:
        "Plug a working lamp into another outlet and watch for 30 seconds.",
    };

    expect(buildMonidVideoQuery(context)).toContain(context.question);
    expect(buildMonidVideoQuery(context)).toContain(
      "Plug a working lamp into another outlet",
    );
    expect(buildMonidVideoQuery(context)).toMatch(/repair guide$/);
    expect(
      buildMonidVideoQuery({
        ...context,
        previousAnswer: {
          question: "Does the lamp work on another outlet?",
          answer: "No, steady",
        },
      }),
    ).toContain("No, steady");

    const longQuery = buildMonidVideoQuery({
      symptom: "Daikon AC Blinking E4",
      question: "Is the outdoor unit's fan spinning with no visible blockage?",
      instruction:
        "From a safe distance, watch the outdoor unit for 30 seconds while the AC tries to run; look for leaves, snow, or debris around the fan and coils. Do not touch or open the unit.",
    });
    expect(longQuery.length).toBeLessThanOrEqual(200);
    expect(longQuery).toMatch(/repair guide$/);
    expect(longQuery).toContain("Daikon AC Blinking E4");
    expect(longQuery).toContain(
      "Is the outdoor unit's fan spinning with no visible blockage?",
    );

    const ranked = rankMonidVideos(
      [
        {
          id: "outletVid1",
          title: "How to check if an outlet is causing flickering lights",
          durationSeconds: 300,
          text: "Plug a lamp into another outlet and check if it flickers.",
        },
        {
          id: "bulbVid123",
          title: "How to reseat a light bulb to stop flickering",
          durationSeconds: 300,
          text: "Switch off the lamp and reseat the bulb firmly.",
        },
      ],
      context,
    );
    expect(ranked.map((video) => video.id)).toEqual([
      "outletVid1",
      "bulbVid123",
    ]);

    expect(
      isTranscriptRelevant(
        "Today we check whether a lamp flickers when plugged into a different outlet. Plug a working lamp into another outlet.",
        context,
      ),
    ).toBe(true);
    expect(
      isTranscriptRelevant(
        "Switch off the lamp and reseat the bulb. If it still flickers, replace the bulb.",
        context,
      ),
    ).toBe(false);
    expect(
      isTranscriptRelevant("This video explains how to bake bread.", context),
    ).toBe(false);
  });

  it("resolves a step video from question context, excludes the previous video, and labels the note", async () => {
    const fetchImpl = fakeFetch(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        endpoint: string;
        input: { body: { query?: string; video?: string } };
      };
      if (body.endpoint === "/free/youtube/search") {
        return jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: {
            videos: [
              {
                id: "oldVideo123",
                url: "https://www.youtube.com/watch?v=oldVideo123",
                title: "Outlet check for flickering lamp",
                channel: { name: "Old Channel" },
                durationSeconds: 300,
              },
              {
                id: "newVideo456",
                url: "https://www.youtube.com/watch?v=newVideo456",
                title: "How to reseat a light bulb",
                channel: { name: "Bulb Tips" },
                durationSeconds: 280,
              },
            ],
          },
        });
      }
      return jsonResponse({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        output: {
          text: "Turn off the lamp and reseat the bulb firmly, then check if it still flickers.",
        },
      });
    });

    const findVideo = createMonidVideoFinder({
      apiKey: "test-monid-key",
      fetchImpl,
    });
    const context = {
      symptom: "My lamp flickers when I switch it on",
      question: "After firmly reseating the bulb, does the flicker stop?",
      instruction:
        "Switch off the lamp, let the bulb cool, then reseat it firmly.",
      excludeUrls: ["https://www.youtube.com/watch?v=oldVideo123"],
    };
    const video = await findVideo(context);

    expect(video).toEqual({
      title: "How to reseat a light bulb",
      url: "https://www.youtube.com/watch?v=newVideo456",
      note: "For: “After firmly reseating the bulb, does the flicker stop?” · Transcript verified via Monid · Bulb Tips.",
    });
    expect(vi.mocked(fetchImpl)).toHaveBeenCalledTimes(2);
    const searchBody = JSON.parse(
      String(
        (vi.mocked(fetchImpl).mock.calls[0] as [string, RequestInit])[1].body,
      ),
    );
    expect(searchBody.input.body.query).toContain(context.question);
    expect(searchBody.input.body.query).toContain("bulb");
    const transcriptBody = JSON.parse(
      String(
        (vi.mocked(fetchImpl).mock.calls[1] as [string, RequestInit])[1].body,
      ),
    );
    expect(transcriptBody.input.body.video).toContain("newVideo456");
  });

  it("returns no video when every candidate transcript is unrelated", async () => {
    const fetchImpl = fakeFetch(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { endpoint: string };
      if (body.endpoint === "/free/youtube/search") {
        return jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: {
            videos: [
              {
                id: "breadVid12",
                url: "https://www.youtube.com/watch?v=breadVid12",
                title: "How to reseat a light bulb",
                durationSeconds: 300,
              },
            ],
          },
        });
      }
      return jsonResponse({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        output: { text: "Today we bake sourdough bread and talk about ovens." },
      });
    });
    const findVideo = createMonidVideoFinder({
      apiKey: "test-monid-key",
      fetchImpl,
    });
    const video = await findVideo({
      symptom: "My lamp flickers when I switch it on",
      question: "After firmly reseating the bulb, does the flicker stop?",
    });
    expect(video).toBeNull();
  });

  it("replaces a stale video with the verified step video and removes videos when none match", () => {
    const markup = `root = Board([safety, branch, video])
safety = SafetyBanner("caution", "Switch off the lamp first.")
branch = DiagnosticBranch("After firmly reseating the bulb, does the flicker stop?", "Yes, steady", "No, still flickers", "Switch off the lamp, let the bulb cool, then reseat it firmly.")
video = VideoGuide("Old outlet video", "https://www.youtube.com/watch?v=oldVideo123", "Old note")`;

    expect(extractBranch(markup)).toEqual({
      question: "After firmly reseating the bulb, does the flicker stop?",
      yesLabel: "Yes, steady",
      noLabel: "No, still flickers",
      instruction:
        "Switch off the lamp, let the bulb cool, then reseat it firmly.",
    });

    const replaced = applyStepVideo(markup, {
      title: "Bulb walkthrough",
      url: "https://www.youtube.com/watch?v=newVideo456",
      note: "For: “After firmly reseating the bulb, does the flicker stop?” · Transcript verified via Monid · Bulb Tips.",
    });
    expect(replaced).not.toContain("oldVideo123");
    expect(replaced).toContain("newVideo456");
    expect(replaced.split("\n")[0]).toBe(
      "root = Board([safety, branch, stepVideoGuide])",
    );

    const stripped = applyStepVideo(markup, null);
    expect(stripped).not.toContain("VideoGuide(");
    expect(stripped).not.toContain("oldVideo123");
    expect(stripped).toContain("DiagnosticBranch(");
  });

  it("strips model-provided videos during runTurn on every turn", async () => {
    const boardWithVideo = `root = Board([safety, branch, video])
safety = SafetyBanner("caution", "Check power.")
branch = DiagnosticBranch("Did it reset?", "Yes", "No", "Press reset once.")
video = VideoGuide("Model video", "https://www.youtube.com/watch?v=abc123XYZ", "")`;
    const result = await runTurn(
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
        generateBoard: vi.fn(async () => boardWithVideo),
      },
    );

    expect(result.markup).not.toContain("VideoGuide(");
    expect(result.markup).not.toContain("abc123XYZ");
    expect(result.markup).toContain("Press reset once.");
  });
});
