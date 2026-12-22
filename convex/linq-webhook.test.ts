/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { Webhook } from "standardwebhooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.*s", "!./**/*.test.*"]);

const SECRET = "whsec_c2VjcmV0X2Zvcl90ZXN0X29ubHk=";
const APP_URL = "http://localhost:3000";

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

function signedRequest(payload: unknown) {
  const body = JSON.stringify(payload);
  const id = (payload as { event_id?: string }).event_id ?? "evt_test";
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = new Webhook(SECRET).sign(
    id,
    new Date(timestamp * 1000),
    body,
  );
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": signature,
    },
    body,
  };
}

function inboundPayload(eventId: string, text: string, chatId = "chat_abc") {
  return {
    event_id: eventId,
    event_type: "message.received",
    webhook_version: "2026-02-03",
    data: {
      id: `msg_${eventId}`,
      direction: "inbound",
      chat: { id: chatId, is_group: false },
      sender_handle: { handle: "+14155551234" },
      parts: [{ type: "text", value: text }],
    },
  };
}

describe("Phase 4 — Linq webhook endpoint (T10, T11)", () => {
  beforeEach(() => {
    vi.stubEnv("LINQ_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("LINQ_API_V3_API_KEY", "test-linq-key");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEBIUS_API_KEY", "test-nebius-key");
    vi.stubEnv("NEBIUS_BASE_URL", "https://api.tokenfactory.nebius.com/v1/");
    vi.stubEnv("NEBIUS_MODEL", "test-model");
    vi.stubEnv("FIRECRAWL_API_KEY", "test-firecrawl-key");
    vi.stubEnv("MONID_API_KEY", "");
    vi.stubEnv("LUXOR_WORKER_URL", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects unsigned or tampered webhook requests", async () => {
    const t = convexTest({ schema, modules });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const body = JSON.stringify(inboundPayload("evt_bad", "Daikin E4"));
    const response = await t.fetch("/webhooks/linq", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": "evt_bad",
        "webhook-timestamp": String(Math.floor(Date.now() / 1000)),
        "webhook-signature": "v1,not-a-real-signature",
      },
      body,
    });

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    const view = await t.query(api.sessions.getByThread, {
      linqThreadId: "chat_abc",
    });
    expect(view).toBeNull();
  });

  it("creates a Linq session, diagnoses it, and sends a reply with the board link", async () => {
    const t = convexTest({ schema, modules });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.firecrawl.dev/v2/search")) {
        return jsonResponse({ success: true, data: { web: [] } });
      }
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      if (url.includes("api.linqapp.com")) {
        return jsonResponse({ chat_id: "chat_abc", message: { id: "msg_out_1" } }, 202);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await t.fetch(
      "/webhooks/linq",
      signedRequest(inboundPayload("evt_1", "Daikin AC blinking E4")),
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as { ok: boolean; slug: string };
    expect(payload.ok).toBe(true);
    expect(payload.slug).toContain("daikin");

    const view = await t.query(api.sessions.getByThread, {
      linqThreadId: "chat_abc",
    });
    expect(view?.session.source).toBe("linq");
    expect(view?.session.openuiMarkup).toContain(
      'branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")',
    );
    expect(view?.session.openuiMarkup).not.toContain("VideoGuide(");
    expect(view?.session.videoStatus).toBe("pending");
    expect(view?.events.map((event) => `${event.role}:${event.channel}`)).toEqual([
      "user:linq",
      "agent:linq",
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const linqCall = fetchMock.mock.calls[2] as unknown as [string, RequestInit];
    expect(String(linqCall[0])).toContain("/v3/messages");
    const linqBody = JSON.parse(String(linqCall[1].body));
    expect(linqBody.to).toEqual(["+14155551234"]);
    const text = linqBody.message.parts[0].value as string;
    expect(text).toContain("Did the light turn on?");
    expect(text).toContain(`${APP_URL}/s/${payload.slug}`);
  });

  it("deduplicates repeated deliveries by event id", async () => {
    const t = convexTest({ schema, modules });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.firecrawl.dev/v2/search")) {
        return jsonResponse({ success: true, data: { web: [] } });
      }
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      if (url.includes("api.linqapp.com")) {
        return jsonResponse({ chat_id: "chat_abc", message: { id: "msg_out_1" } }, 202);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const request = signedRequest(inboundPayload("evt_dup", "Daikin AC blinking E4"));
    const first = await t.fetch("/webhooks/linq", request);
    const second = await t.fetch("/webhooks/linq", request);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ ok: true, duplicate: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const view = await t.query(api.sessions.getByThread, {
      linqThreadId: "chat_abc",
    });
    expect(view?.events).toHaveLength(2);
  });

  it("advances an existing Linq session when the user replies YES/NO", async () => {
    const t = convexTest({ schema, modules });
    const created = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "linq",
      linqThreadId: "chat_abc",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.firecrawl.dev/v2/search")) {
        return jsonResponse({ success: true, data: { web: [] } });
      }
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      if (url.includes("api.linqapp.com")) {
        return jsonResponse({ chat_id: "chat_abc", message: { id: "msg_out_2" } }, 202);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await t.fetch(
      "/webhooks/linq",
      signedRequest(inboundPayload("evt_yes", "NO")),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, slug: created.slug });

    const view = await t.query(api.sessions.getByThread, {
      linqThreadId: "chat_abc",
    });
    expect(view?.session.openuiMarkup).toContain(
      'branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")',
    );
    expect(view?.session.openuiMarkup).not.toContain("VideoGuide(");
    expect(view?.session.videoStatus).toBe("pending");
    expect(view?.session.currentStepIndex).toBe(1);
    expect(view?.events.map((event) => event.role)).toEqual([
      "user",
      "user",
      "agent",
    ]);
    expect(view?.events[1].text).toBe("No: Did that change the symptom?");
    expect(view?.events[1].channel).toBe("linq");

    const nebiusCall = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    const body = JSON.parse(String(nebiusCall[1].body));
    expect(
      body.messages.some((message: { content: string }) =>
        message.content.includes("No: Did that change the symptom?"),
      ),
    ).toBe(true);

    const linqCall = fetchMock.mock.calls[2] as unknown as [string, RequestInit];
    const linqBody = JSON.parse(String(linqCall[1].body));
    expect(linqBody.message.parts[0].value).toContain(
      `${APP_URL}/s/${created.slug}`,
    );
  });

  it("steers an existing Linq session when the user replies with free text", async () => {
    const t = convexTest({ schema, modules });
    const created = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "linq",
      linqThreadId: "chat_abc",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.firecrawl.dev/v2/search")) {
        return jsonResponse({ success: true, data: { web: [] } });
      }
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      if (url.includes("api.linqapp.com")) {
        return jsonResponse({ chat_id: "chat_abc", message: { id: "msg_out_3" } }, 202);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const replyText = "The fan is spinning but the air is still warm.";
    const response = await t.fetch(
      "/webhooks/linq",
      signedRequest(inboundPayload("evt_freeform", replyText)),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, slug: created.slug });

    const view = await t.query(api.sessions.getByThread, {
      linqThreadId: "chat_abc",
    });
    expect(view?.session.currentStepIndex).toBe(1);
    expect(view?.session.openuiMarkup).toBe(BOARD);
    expect(view?.session.videoStatus).toBe("pending");
    expect(view?.events.map((event) => event.role)).toEqual([
      "user",
      "user",
      "agent",
    ]);
    expect(view?.events[1].text).toBe(replyText);
    expect(view?.events[1].channel).toBe("linq");

    const nebiusCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes("tokenfactory.nebius.com"),
    ) as unknown as [string, RequestInit];
    const body = JSON.parse(String(nebiusCall[1].body));
    expect(
      body.messages.some((message: { content: string }) =>
        message.content.includes(replyText),
      ),
    ).toBe(true);

    const linqCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes("api.linqapp.com"),
    ) as unknown as [string, RequestInit];
    const linqBody = JSON.parse(String(linqCall[1].body));
    expect(linqBody.message.parts[0].value).toContain(
      `${APP_URL}/s/${created.slug}`,
    );
  });

  it("acknowledges Linq opt-out send rejections without retrying", async () => {
    const t = convexTest({ schema, modules });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.firecrawl.dev/v2/search")) {
        return jsonResponse({ success: true, data: { web: [] } });
      }
      if (url.includes("tokenfactory.nebius.com")) {
        return sseResponse([BOARD]);
      }
      if (url.includes("api.linqapp.com")) {
        return jsonResponse(
          {
            success: false,
            error: { status: 403, code: 2024, message: "recipient opted out" },
          },
          403,
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await t.fetch(
      "/webhooks/linq",
      signedRequest(inboundPayload("evt_optout_race", "Daikin AC blinking E4")),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, suppressed: true });
  });

  it("marks a Linq session solved and records numbered feedback replies", async () => {
    const t = convexTest({ schema, modules });
    const created = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "linq",
      linqThreadId: "chat_abc",
    });
    await t.mutation(internal.sessions.completeTurn, {
      sessionId: created.sessionId,
      markup: BOARD,
      agentText: "Did the light turn on?",
      advanceStep: false,
      videoStatus: "pending",
      videoQuestion: "Did the light turn on?",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.linqapp.com")) {
        return jsonResponse(
          { chat_id: "chat_abc", message: { id: "msg_out_solved" } },
          202,
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const solvedResponse = await t.fetch(
      "/webhooks/linq",
      signedRequest(inboundPayload("evt_solved", "SOLVED")),
    );
    expect(solvedResponse.status).toBe(200);
    expect(await solvedResponse.json()).toMatchObject({
      ok: true,
      slug: created.slug,
    });

    let view = await t.query(api.sessions.getByThread, {
      linqThreadId: "chat_abc",
    });
    expect(view?.session.status).toBe("resolved");
    expect(view?.session.videoStatus).toBe("none");
    expect(view?.events.at(-1)?.text).toBe("Marked issue as solved");
    const solvedText = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ).message.parts[0].value as string;
    expect(solvedText).toMatch(/issue solved/i);
    expect(solvedText).toContain("1 How to Check, 2 Video, 3 Verification");

    const feedbackResponse = await t.fetch(
      "/webhooks/linq",
      signedRequest(inboundPayload("evt_feedback", "1")),
    );
    expect(feedbackResponse.status).toBe(200);
    view = await t.query(api.sessions.getByThread, {
      linqThreadId: "chat_abc",
    });
    expect(view?.session.feedbackHelpful).toEqual(["How to Check"]);
    expect(view?.session.feedbackSubmittedAt).toBeTypeOf("number");
    const feedbackText = JSON.parse(
      String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body),
    ).message.parts[0].value as string;
    expect(feedbackText).toMatch(/thanks — feedback saved/i);
    expect(feedbackText).toContain(`${APP_URL}/s/${created.slug}`);
  });

  it("ignores outbound echoes and non-message events", async () => {
    const t = convexTest({ schema, modules });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const outbound = inboundPayload("evt_out", "FixFlow reply");
    outbound.data.direction = "outbound";
    const response = await t.fetch("/webhooks/linq", signedRequest(outbound));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, ignored: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
