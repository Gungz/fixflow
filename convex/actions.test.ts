/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { inferSafetyLevel } from "./lib";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.*s", "!./**/*.test.*"]);

const BOARD = `root = Board([safety, branch])
safety = SafetyBanner("safe", "Check power.")
branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")`;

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

describe("Phase 2 — Convex actions", () => {
  beforeEach(() => {
    vi.stubEnv("NEBIUS_API_KEY", "test-nebius-key");
    vi.stubEnv("NEBIUS_BASE_URL", "https://api.tokenfactory.nebius.com/v1/");
    vi.stubEnv("NEBIUS_MODEL", "test-model");
    vi.stubEnv("FIRECRAWL_API_KEY", "test-firecrawl-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("classifies hazards as call_pro", () => {
    expect(inferSafetyLevel("Gas smell near stove")).toBe("call_pro");
    expect(inferSafetyLevel("I smell gas near the stove")).toBe("call_pro");
    expect(inferSafetyLevel("Burning smell from breaker panel")).toBe(
      "call_pro",
    );
    expect(inferSafetyLevel("Outlet is dead")).toBe("caution");
    expect(inferSafetyLevel("Router light is red")).toBe("safe");
  });

  it("advances the session on submitBranch and persists the next board (T3)", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Router light is red",
      source: "web",
    });

    const fetchMock = vi.fn(async () =>
      sseResponse([BOARD.slice(0, 40), BOARD.slice(40)]),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await t.action(api.actions.submitBranch, {
      sessionId,
      question: "Is the breaker tripped?",
      answer: "No",
    });

    expect(result.markup).toBe(BOARD);

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.openuiMarkup).toBe(BOARD);
    expect(view?.session.currentStepIndex).toBe(1);
    expect(view?.session.isGenerating).toBe(false);
    expect(view?.events.map((event) => event.role)).toEqual([
      "user",
      "user",
      "agent",
    ]);
    expect(view?.events[1].text).toBe("No: Is the breaker tripped?");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      "https://api.tokenfactory.nebius.com/v1/chat/completions",
    );
    const body = JSON.parse(String(init.body));
    expect(
      body.messages.some((message: { content: string }) =>
        message.content.includes("No: Is the breaker tripped?"),
      ),
    ).toBe(true);
  });

  it("scrapes a manual URL with Firecrawl before calling Nebius (T7)", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Check this manual https://example.com/manual",
      source: "web",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.firecrawl.dev")) {
        return jsonResponse({
          success: true,
          data: {
            markdown: "Error E4 means outdoor unit fault.",
            metadata: {
              title: "Daikin Manual",
              sourceURL: "https://example.com/manual",
            },
          },
        });
      }
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await t.action(api.actions.startDiagnosis, { sessionId });
    expect(result.markup).toBe(BOARD);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls[0]).toContain("api.firecrawl.dev");
    expect(urls[1]).toContain("tokenfactory.nebius.com");

    const nebiusCall = fetchMock.mock.calls[1] as unknown as [
      string,
      RequestInit,
    ];
    const body = JSON.parse(String(nebiusCall[1].body));
    expect(
      body.messages.some((message: { content: string }) =>
        message.content.includes("Error E4 means outdoor unit fault."),
      ),
    ).toBe(true);

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.openuiMarkup).toBe(BOARD);
    expect(view?.events.at(-1)?.role).toBe("agent");
    expect(view?.events.at(-1)?.text).toBe("Did the light turn on?");
  });

  it("blocks DIY steps for hazards with call_pro banner and no model call (T6)", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Gas smell near the water heater",
      source: "web",
    });

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await t.action(api.actions.startDiagnosis, { sessionId });
    expect(result.markup).toContain('SafetyBanner("call_pro"');
    expect(result.markup).toMatch(/licensed technician/i);
    expect(fetchMock).not.toHaveBeenCalled();

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.safetyLevel).toBe("call_pro");
    expect(view?.session.openuiMarkup).toContain('SafetyBanner("call_pro"');
    expect(view?.session.isGenerating).toBe(false);
  });

  it("advances the session on submitReply with free-text steering", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "web",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("api.firecrawl.dev")) {
        return jsonResponse({ success: true, data: { web: [] } });
      }
      return sseResponse([BOARD]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const reply = "The fan spins now, but the air is still warm.";
    const result = await t.action(api.actions.submitReply, {
      sessionId,
      question: "The AI guide failed. Is it better or worse now?",
      text: reply,
    });

    expect(result.markup).toBe(BOARD);

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.openuiMarkup).toBe(BOARD);
    expect(view?.session.currentStepIndex).toBe(1);
    expect(view?.session.isGenerating).toBe(false);
    expect(view?.events.map((event) => event.role)).toEqual([
      "user",
      "user",
      "agent",
    ]);
    expect(view?.events[1].text).toBe(reply);

    const nebiusCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes("tokenfactory.nebius.com"),
    ) as unknown as [string, RequestInit];
    const body = JSON.parse(String(nebiusCall[1].body));
    expect(
      body.messages.some((message: { content: string }) =>
        message.content.includes(reply),
      ),
    ).toBe(true);
  });

  it("rejects empty or oversized free-text replies", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId } = await t.mutation(api.sessions.create, {
      symptom: "Router light is red",
      source: "web",
    });

    await expect(
      t.action(api.actions.submitReply, {
        sessionId,
        question: "What changed?",
        text: "   ",
      }),
    ).rejects.toThrow("Reply is required");
    await expect(
      t.action(api.actions.submitReply, {
        sessionId,
        question: "What changed?",
        text: "x".repeat(601),
      }),
    ).rejects.toThrow("Reply is too long");
  });

  it("persists fallback diagnostics and clears them after a successful retry turn", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Router light is red",
      source: "web",
    });

    let valid = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("tokenfactory.nebius.com")) {
        throw new Error(`unexpected fetch: ${String(input)}`);
      }
      const body = JSON.parse(String(init?.body));
      if (!valid) {
        if (body.stream === false) {
          return jsonResponse({
            choices: [{ message: { content: "Unplug the router." } }],
          });
        }
        return sseResponse(["Unplug the router."]);
      }
      return sseResponse([BOARD]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await t.action(api.actions.startDiagnosis, { sessionId });
    expect(result.fallbackUsed).toBe(true);
    expect(result.markup).toContain(
      "The AI guide failed. Is it better or worse now?",
    );
    expect(warn).toHaveBeenCalled();

    const failed = await t.query(api.sessions.getBySlug, { slug });
    expect(failed?.session.fallbackUsed).toBe(true);
    expect(failed?.session.generationError).toBe(
      "Model returned invalid board markup",
    );
    expect(failed?.events.at(-1)?.text).toBe(
      "The AI guide failed. Is it better or worse now?",
    );

    valid = true;
    await t.action(api.actions.submitReply, {
      sessionId,
      question: "The AI guide failed. Is it better or worse now?",
      text: "The light is still red.",
    });

    const recovered = await t.query(api.sessions.getBySlug, { slug });
    expect(recovered?.session.fallbackUsed).toBe(false);
    expect(recovered?.session.generationError).toBeUndefined();
    warn.mockRestore();
  });
});
