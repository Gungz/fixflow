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
    vi.stubEnv("MONID_API_KEY", "");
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

  it("auto-discovers a repair source with Firecrawl search and continues without a receipt when the worker fails", async () => {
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
      if (url.includes("api.firecrawl.dev/v2/search")) {
        return jsonResponse({
          success: true,
          data: {
            web: [
              {
                url: "https://example.com/daikin-manual.pdf",
                title: "Daikin Service Manual — E4",
                description: "Error E4 troubleshooting",
              },
            ],
          },
        });
      }
      if (url.includes("api.firecrawl.dev/v2/scrape")) {
        return jsonResponse({
          success: true,
          data: {
            markdown: "| Outdoor Unit | E4 | Actuation of low pressure switch |",
            metadata: {
              title: "Daikin Service Manual",
              sourceURL: "https://example.com/daikin-manual.pdf",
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

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls[0]).toContain("api.firecrawl.dev/v2/search");
    expect(urls[1]).toContain("api.firecrawl.dev/v2/scrape");
    expect(urls[2]).toBe("http://worker.test/verify");
    expect(urls[3]).toContain("tokenfactory.nebius.com");

    expect(result.markup).toContain(
      'safety = SafetyBanner("safe", "Check power.")',
    );
    expect(result.markup).toContain(
      'branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")',
    );
    expect(result.markup).not.toContain("VideoGuide(");
    expect(result.markup).not.toContain("VerifyReceipt");

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.videoStatus).toBe("pending");
    expect(view?.session.videoQuestion).toBe("Did the light turn on?");
    expect(view?.session.openuiMarkup).not.toContain("VideoGuide(");
    expect(view?.session.manualUrl).toBe(
      "https://example.com/daikin-manual.pdf",
    );
    expect(view?.session.manualTitle).toBe("Daikin Service Manual");
    expect(view?.session.manualExcerpt).toContain(
      "Actuation of low pressure switch",
    );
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
      const url = String(input);
      if (url.includes("api.firecrawl.dev/v2/search")) {
        return jsonResponse({ success: true, data: { web: [] } });
      }
      return sseResponse([BOARD]);
    });
    vi.stubGlobal("fetch", fetchMock);

    await t.action(api.actions.startDiagnosis, { sessionId });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain(
      "tokenfactory.nebius.com",
    );
  });

  it("validates an error code against the scraped manual inside Luxor", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Daikin E4 https://example.com/manual",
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
      if (url === "http://worker.test/verify") {
        return jsonResponse({
          label: "Error code E4",
          sandbox_id: "sbx_manual_123",
          exit_code: 0,
          stdout:
            'E4: outdoor unit fault — manual line: "Error E4 means outdoor unit fault." (source: https://example.com/manual)',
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

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls[0]).toContain("api.firecrawl.dev");
    expect(urls[1]).toBe("http://worker.test/verify");
    expect(urls[2]).toContain("tokenfactory.nebius.com");

    const workerBody = JSON.parse(
      String(
        (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body,
      ),
    );
    expect(workerBody.label).toBe("Error code E4");
    expect(workerBody.code).toContain("Error E4 means outdoor unit fault.");
    expect(workerBody.code).toContain("https://example.com/manual");
    expect(result.markup).toContain("sbx_manual_123");

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.manualUrl).toBe("https://example.com/manual");
    expect(view?.session.manualTitle).toBe("Daikin Manual");
    expect(view?.session.manualExcerpt).toContain(
      "Error E4 means outdoor unit fault.",
    );
    expect(view?.events.some((event) => event.luxorRunId === "sbx_manual_123")).toBe(
      true,
    );
  });

  it("uses an AI-constructed verification plan for generic manual-backed facts", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "What fuse does the manual specify? https://example.com/manual",
      source: "web",
    });

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("api.firecrawl.dev")) {
          return jsonResponse({
            success: true,
            data: {
              markdown: "Fuse rating: 15A.",
              metadata: {
                title: "Device Manual",
                sourceURL: "https://example.com/manual",
              },
            },
          });
        }
        if (url.includes("tokenfactory.nebius.com")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            stream?: boolean;
          };
          if (body.stream === false) {
            return jsonResponse({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      needed: true,
                      label: "Fuse rating",
                      code: "print('Fuse rating: 15A (manual: https://example.com/manual)')",
                    }),
                  },
                },
              ],
            });
          }
          return sseResponse([BOARD]);
        }
        if (url === "http://worker.test/verify") {
          return jsonResponse({
            label: "Fuse rating",
            sandbox_id: "sbx_ai_123",
            exit_code: 0,
            stdout: "Fuse rating: 15A (manual: https://example.com/manual)",
            stderr: "",
          });
        }
        throw new Error(`unexpected fetch: ${url}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await t.action(api.actions.startDiagnosis, { sessionId });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls[0]).toContain("api.firecrawl.dev");
    expect(urls[1]).toContain("tokenfactory.nebius.com");
    expect(urls[2]).toBe("http://worker.test/verify");
    expect(urls[3]).toContain("tokenfactory.nebius.com");

    const plannerBody = JSON.parse(
      String(
        (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body,
      ),
    );
    expect(plannerBody.stream).toBe(false);
    expect(
      plannerBody.messages.some((message: { content: string }) =>
        message.content.includes("Fuse rating: 15A."),
      ),
    ).toBe(true);

    const workerBody = JSON.parse(
      String(
        (fetchMock.mock.calls[2] as unknown as [string, RequestInit])[1].body,
      ),
    );
    expect(workerBody).toEqual({
      label: "Fuse rating",
      code: "print('Fuse rating: 15A (manual: https://example.com/manual)')",
    });
    expect(result.markup).toContain("VerifyReceipt(");
    expect(result.markup).toContain("sbx_ai_123");
    expect(result.markup).toContain("Fuse rating: 15A");

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.events.some((event) => event.luxorRunId === "sbx_ai_123")).toBe(
      true,
    );
  });
});
