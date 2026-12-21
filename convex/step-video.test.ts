/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.*s", "!./**/*.test.*"]);

const BOARD = `root = Board([safety, branch])
safety = SafetyBanner("caution", "Keep the lamp unplugged while moving it.")
branch = DiagnosticBranch("Does the lamp flicker on another outlet?", "Yes, still flickers", "No, steady", "Plug a working lamp into another outlet and watch for 30 seconds.")`;

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`,
          ),
        );
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Step video enrichment", () => {
  beforeEach(() => {
    vi.stubEnv("NEBIUS_API_KEY", "test-nebius-key");
    vi.stubEnv("NEBIUS_BASE_URL", "https://api.tokenfactory.nebius.com/v1/");
    vi.stubEnv("NEBIUS_MODEL", "test-model");
    vi.stubEnv("FIRECRAWL_API_KEY", "test-firecrawl-key");
    vi.stubEnv("MONID_API_KEY", "test-monid-key");
    vi.stubEnv("LUXOR_WORKER_URL", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("patches a pending board with the verified step video and ignores stale results", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "My lamp flickers when I switch it on",
      source: "web",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      if (url === "https://api.monid.ai/v1/run") {
        const body = JSON.parse(String(init?.body)) as {
          endpoint: string;
          input: { body: { query?: string } };
        };
        if (body.endpoint === "/free/youtube/search") {
          expect(body.input.body.query).toContain(
            "Does the lamp flicker on another outlet?",
          );
          expect(body.input.body.query).toContain("Plug a working lamp");
          expect(body.input.body.query).toMatch(/how to check$/);
          return jsonResponse({
            status: "COMPLETED",
            providerResponse: { httpStatus: 200 },
            output: {
              videos: [
                {
                  id: "outletVid1",
                  url: "https://www.youtube.com/watch?v=outletVid1",
                  title: "How to check if an outlet is causing flickering lights",
                  channel: { name: "Lamp Tips" },
                  durationSeconds: 300,
                },
              ],
            },
          });
        }
        return jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: {
            text: "Plug a working lamp into another outlet and check if it flickers. This outlet test shows whether the lamp is the problem.",
          },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await t.action(api.actions.startDiagnosis, { sessionId });

    const pending = await t.query(api.sessions.getBySlug, { slug });
    expect(pending?.session.videoStatus).toBe("pending");
    expect(pending?.session.openuiMarkup).not.toContain("VideoGuide(");

    await t.action(internal.actions.resolveStepVideo, {
      sessionId,
      question: "Does the lamp flicker on another outlet?",
      instruction:
        "Plug a working lamp into another outlet and watch for 30 seconds.",
    });

    const resolved = await t.query(api.sessions.getBySlug, { slug });
    expect(resolved?.session.videoStatus).toBe("ready");
    expect(resolved?.session.openuiMarkup).toContain(
      "https://www.youtube.com/watch?v=outletVid1",
    );
    expect(resolved?.session.openuiMarkup).toContain("For: “Does the lamp flicker on another outlet?”");
    expect(resolved?.session.openuiMarkup).toContain("Lamp Tips");
    expect(resolved?.session.openuiMarkup.split("\n")[0]).toBe(
      "root = Board([safety, branch, stepVideoGuide])",
    );

    const stale = await t.mutation(internal.sessions.completeStepVideo, {
      sessionId,
      question: "A stale question",
      expectedStepIndex: resolved!.session.currentStepIndex,
      markup: "root = Board([safety])",
      videoStatus: "none",
    });
    expect(stale).toBe(false);
    const afterStale = await t.query(api.sessions.getBySlug, { slug });
    expect(afterStale?.session.videoStatus).toBe("ready");
    expect(afterStale?.session.openuiMarkup).toContain("outletVid1");
  });

  it("stores two verified videos and numbers them on the board", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "My lamp flickers when I switch it on",
      source: "web",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      if (url === "https://api.monid.ai/v1/run") {
        const body = JSON.parse(String(init?.body)) as { endpoint: string };
        if (body.endpoint === "/free/youtube/search") {
          return jsonResponse({
            status: "COMPLETED",
            providerResponse: { httpStatus: 200 },
            output: {
              videos: [
                {
                  id: "outletVid1",
                  url: "https://www.youtube.com/watch?v=outletVid1",
                  title: "How to check an outlet for flickering lights",
                  channel: { name: "Lamp Tips" },
                  durationSeconds: 300,
                },
                {
                  id: "outletVid2",
                  url: "https://www.youtube.com/watch?v=outletVid2",
                  title: "Outlet tester walkthrough",
                  channel: { name: "Home Wiring" },
                  durationSeconds: 260,
                },
              ],
            },
          });
        }
        return jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: {
            text: "Plug a working lamp into another outlet and check if it flickers. This outlet test shows whether the lamp is the problem.",
          },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await t.action(api.actions.startDiagnosis, { sessionId });
    await t.action(internal.actions.resolveStepVideo, {
      sessionId,
      question: "Does the lamp flicker on another outlet?",
      instruction:
        "Plug a working lamp into another outlet and watch for 30 seconds.",
    });

    const resolved = await t.query(api.sessions.getBySlug, { slug });
    expect(resolved?.session.videoStatus).toBe("ready");
    expect(resolved?.session.openuiMarkup.split("\n")[0]).toBe(
      "root = Board([safety, branch, stepVideoGuide, stepVideoGuide2])",
    );
    expect(resolved?.session.openuiMarkup).toContain("outletVid1");
    expect(resolved?.session.openuiMarkup).toContain("outletVid2");
    expect(resolved?.session.openuiMarkup).toContain(
      "Video 1 for This Question",
    );
    expect(resolved?.session.openuiMarkup).toContain(
      "Video 2 for This Question",
    );
  });

  it("clears pending state without adding a video when nothing passes verification", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "My lamp flickers when I switch it on",
      source: "web",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      if (url === "https://api.monid.ai/v1/run") {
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
                  title: "How to check an outlet",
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
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await t.action(api.actions.startDiagnosis, { sessionId });
    await t.action(internal.actions.resolveStepVideo, {
      sessionId,
      question: "Does the lamp flicker on another outlet?",
      instruction:
        "Plug a working lamp into another outlet and watch for 30 seconds.",
    });

    const resolved = await t.query(api.sessions.getBySlug, { slug });
    expect(resolved?.session.videoStatus).toBe("none");
    expect(resolved?.session.openuiMarkup).not.toContain("VideoGuide(");
    expect(resolved?.session.openuiMarkup).toContain("DiagnosticBranch(");
  });
});
