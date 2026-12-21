/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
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

describe("Phase 3 — Luxor verification through Convex actions (T8)", () => {
  beforeEach(() => {
    vi.stubEnv("NEBIUS_API_KEY", "test-nebius-key");
    vi.stubEnv("NEBIUS_BASE_URL", "https://api.tokenfactory.nebius.com/v1/");
    vi.stubEnv("NEBIUS_MODEL", "test-model");
    vi.stubEnv("FIRECRAWL_API_KEY", "test-firecrawl-key");
    vi.stubEnv("LUXOR_WORKER_URL", "http://worker.test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("verifies a numeric spec, persists a luxor event, and renders VerifyReceipt", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "How many watts is 120V at 15A?",
      source: "web",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "http://worker.test/verify") {
        return jsonResponse({
          label: "Max load",
          sandbox_id: "sbx_real_123",
          exit_code: 0,
          stdout: "1800",
          stderr: "",
        });
      }
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await t.action(api.actions.startDiagnosis, { sessionId });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe("http://worker.test/verify");

    const workerBody = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(workerBody.label).toBe("Max load");
    expect(workerBody.code).toContain("120");
    expect(workerBody.code).toContain("15");

    const nebiusBody = JSON.parse(
      String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body),
    );
    expect(
      nebiusBody.messages.some(
        (message: { content: string }) =>
          message.content.includes("sbx_real_123") &&
          message.content.includes("1800"),
      ),
    ).toBe(true);

    expect(result.markup).toContain("VerifyReceipt(");
    expect(result.markup).toContain("sbx_real_123");
    expect(result.markup).toContain("1800");

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.openuiMarkup).toContain("VerifyReceipt(");
    expect(view?.session.openuiMarkup).toContain("sbx_real_123");

    const luxorEvent = view?.events.find((event) => event.role === "luxor");
    expect(luxorEvent).toBeTruthy();
    expect(luxorEvent?.luxorRunId).toBe("sbx_real_123");
    expect(luxorEvent?.text).toContain("Max load");
    expect(luxorEvent?.text).toContain("1800");
    expect(view?.events.at(-1)?.role).toBe("agent");
  });

  it("continues diagnosis without a receipt when the worker fails", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "web",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "http://worker.test/verify") {
        return new Response("worker down", { status: 503 });
      }
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await t.action(api.actions.startDiagnosis, { sessionId });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.markup).toContain(
      'safety = SafetyBanner("safe", "Check power.")',
    );
    expect(result.markup).toContain(
      'branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")',
    );
    expect(result.markup).toContain("VideoGuide(");
    expect(result.markup).not.toContain("VerifyReceipt");

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.events.some((event) => event.role === "luxor")).toBe(false);
    expect(view?.events.at(-1)?.role).toBe("agent");
  });

  it("skips Luxor verification when LUXOR_WORKER_URL is not configured", async () => {
    vi.stubEnv("LUXOR_WORKER_URL", "");
    const t = convexTest({ schema, modules });
    const { sessionId } = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "web",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return sseResponse([BOARD]);
    });
    vi.stubGlobal("fetch", fetchMock);

    await t.action(api.actions.startDiagnosis, { sessionId });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("tokenfactory.nebius.com");
  });
});
