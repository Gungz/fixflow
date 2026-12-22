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

  it("keeps safety and question components when patching a type-name root with a video", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "My lamp flickers when I switch it on",
      source: "web",
    });
    const question = "Does the lamp flicker on another outlet?";
    const typeRootBoard = `root = Board([SafetyBanner, DiagnosticBranch])
safety = SafetyBanner("caution", "Keep the lamp unplugged while moving it.")
branch = DiagnosticBranch(${JSON.stringify(question)}, "Yes, still flickers", "No, steady", "Plug a working lamp into another outlet and watch for 30 seconds.")`;

    await t.mutation(internal.sessions.completeTurn, {
      sessionId,
      markup: typeRootBoard,
      agentText: question,
      advanceStep: false,
      videoStatus: "pending",
      videoQuestion: question,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url !== "https://api.monid.ai/v1/run") {
        throw new Error(`unexpected fetch: ${url}`);
      }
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
    });
    vi.stubGlobal("fetch", fetchMock);

    await t.action(internal.actions.resolveStepVideo, {
      sessionId,
      question,
      instruction:
        "Plug a working lamp into another outlet and watch for 30 seconds.",
    });

    const resolved = await t.query(api.sessions.getBySlug, { slug });
    expect(resolved?.session.videoStatus).toBe("ready");
    expect(resolved?.session.openuiMarkup.split("\n")[0]).toBe(
      "root = Board([safety, branch, stepVideoGuide])",
    );
    expect(resolved?.session.openuiMarkup).toContain("SafetyBanner(");
    expect(resolved?.session.openuiMarkup).toContain("DiagnosticBranch(");
    expect(resolved?.session.openuiMarkup).toContain("outletVid1");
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

  it("adds a Luxor receipt when the LLM matches How to Check to a video transcript", async () => {
    vi.stubEnv("LUXOR_API_KEY", "");
    vi.stubEnv("LUXORAI_API_KEY", "");
    vi.stubEnv("LUXOR_WORKER_URL", "https://luxor.test");

    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "My lamp flickers when I switch it on",
      source: "web",
    });
    const transcript =
      "Plug a working lamp into another outlet and check if it flickers. This outlet test shows whether the lamp is the problem.";

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("tokenfactory.nebius.com")) {
        const body = JSON.parse(String(init?.body)) as { stream?: boolean };
        if (body.stream === false) {
          return jsonResponse({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    matches: true,
                    label: "Outlet check shown in video",
                    summary:
                      "Video shows plugging a working lamp into another outlet and checking for flicker.",
                    evidence: [
                      "Plug a working lamp into another outlet and check if it flickers.",
                    ],
                  }),
                },
              },
            ],
          });
        }
        return sseResponse([BOARD]);
      }
      if (url === "https://luxor.test/verify") {
        return jsonResponse({
          label: "Outlet check shown in video",
          sandbox_id: "sbx_transcript_123",
          exit_code: 0,
          stdout:
            "“Plug a working lamp into another outlet and check if it flickers.” — Video shows the outlet check. (source: https://www.youtube.com/watch?v=outletVid1)",
          stderr: "",
        });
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
              ],
            },
          });
        }
        return jsonResponse({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          output: { text: transcript },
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

    const verificationArgs = {
      sessionId,
      question: "Does the lamp flicker on another outlet?",
      instruction:
        "Plug a working lamp into another outlet and watch for 30 seconds.",
      expectedStepIndex: 0,
      videos: [
        {
          title: "How to check an outlet for flickering lights",
          url: "https://www.youtube.com/watch?v=outletVid1",
          note: "For: “Does the lamp flicker on another outlet?” · Transcript verified via Monid · Lamp Tips.",
          transcript,
        },
      ],
    };

    await t.action(internal.actions.resolveStepVerification, {
      ...verificationArgs,
      expectedStepIndex: 99,
    });
    const before = await t.query(api.sessions.getBySlug, { slug });
    expect(before?.session.openuiMarkup).not.toContain("VerifyReceipt(");

    await t.action(internal.actions.resolveStepVerification, verificationArgs);
    const resolved = await t.query(api.sessions.getBySlug, { slug });
    expect(resolved?.session.openuiMarkup.split("\n")[0]).toBe(
      "root = Board([safety, branch, verifiedReceipt, stepVideoGuide])",
    );
    expect(resolved?.session.openuiMarkup).toContain(
      'VerifyReceipt("Outlet check shown in video"',
    );
    expect(resolved?.session.openuiMarkup).toContain("sbx_transcript_123");
    expect(
      resolved?.events.some(
        (event) =>
          event.role === "luxor" &&
          event.luxorRunId === "sbx_transcript_123",
      ),
    ).toBe(true);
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
