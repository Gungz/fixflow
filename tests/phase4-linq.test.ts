import { Webhook } from "standardwebhooks";
import { describe, expect, it, vi } from "vitest";
import {
  buildLinqFeedbackThanksText,
  buildLinqReplyText,
  buildLinqSolvedReplyText,
  createLinqClient,
  isLinqOptOutError,
  isOptOutMessage,
  isSolvedMessage,
  parseLinqFeedbackReply,
  parseLinqWebhook,
  verifyLinqWebhook,
} from "@/lib/linq";

const SECRET = "whsec_c2VjcmV0X2Zvcl90ZXN0X29ubHk=";

function signBody(body: string, id = "evt_1") {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = new Webhook(SECRET).sign(id, new Date(timestamp * 1000), body);
  return {
    "webhook-id": id,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": signature,
  };
}

function fakeFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
) {
  return vi.fn(handler) as unknown as typeof fetch;
}

describe("Phase 4 — Linq webhook parsing and signature verification (T10)", () => {
  it("verifies a Standard Webhooks signature and rejects tampering", () => {
    const body = JSON.stringify({ event_id: "evt_1", event_type: "message.received" });
    const headers = signBody(body);

    const verified = verifyLinqWebhook(body, headers, SECRET);
    expect(verified).toEqual({
      event_id: "evt_1",
      event_type: "message.received",
    });

    expect(() =>
      verifyLinqWebhook(body.replace("evt_1", "evt_2"), headers, SECRET),
    ).toThrow();
    expect(() => verifyLinqWebhook(body, headers, "")).toThrow(
      /LINQ_WEBHOOK_SECRET/,
    );
  });

  it("parses a V2 message.received payload", () => {
    const event = parseLinqWebhook({
      event_id: "evt_1",
      event_type: "message.received",
      webhook_version: "2026-02-03",
      data: {
        id: "msg_1",
        direction: "inbound",
        chat: { id: "chat_abc", is_group: false },
        sender_handle: { handle: "+14155551234" },
        parts: [
          { type: "text", value: "Daikin AC blinking E4" },
        ],
      },
    });

    expect(event).toEqual({
      eventId: "evt_1",
      eventType: "message.received",
      chatId: "chat_abc",
      senderHandle: "+14155551234",
      text: "Daikin AC blinking E4",
      direction: "inbound",
      isGroup: false,
    });
  });

  it("parses a legacy V1 message.received payload", () => {
    const event = parseLinqWebhook({
      event_id: "evt_legacy",
      event_type: "message.received",
      data: {
        chat_id: "chat_legacy",
        is_from_me: false,
        sender_handle: { handle: "+14155550000" },
        message: {
          parts: [{ type: "text", value: "YES" }],
        },
      },
    });

    expect(event).toMatchObject({
      eventId: "evt_legacy",
      chatId: "chat_legacy",
      senderHandle: "+14155550000",
      text: "YES",
      direction: "inbound",
    });
  });

  it("builds a concise reply with the live board link", () => {
    const markup = `root = Board([safety, branch])
safety = SafetyBanner("safe", "Check power.")
branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")`;

    const text = buildLinqReplyText({
      slug: "daikin-e4-ab12",
      markup,
      appUrl: "https://fixflow.example/",
    });

    expect(text).toContain("Did the light turn on?");
    expect(text).toContain("https://fixflow.example/s/daikin-e4-ab12");
    expect(text.length).toBeLessThanOrEqual(320);

    const hazard = buildLinqReplyText({
      slug: "gas-leak-zz99",
      markup: `root = Board([safety])\nsafety = SafetyBanner("call_pro", "Stop.")`,
      appUrl: "https://fixflow.example",
    });
    expect(hazard).toMatch(/licensed technician/i);
    expect(hazard).toContain("https://fixflow.example/s/gas-leak-zz99");
  });

  it("detects opt-out messages", () => {
    expect(isOptOutMessage("STOP")).toBe(true);
    expect(isOptOutMessage("please stop messaging me")).toBe(true);
    expect(isOptOutMessage("YES")).toBe(false);
  });

  it("builds solved and feedback replies and parses numbered feedback", () => {
    expect(isSolvedMessage("SOLVED")).toBe(true);
    expect(isSolvedMessage("it's fixed")).toBe(true);
    expect(isSolvedMessage("NO")).toBe(false);

    const solved = buildLinqSolvedReplyText({
      slug: "lamp-flicker-ab12",
      appUrl: "https://fixflow.example/",
    });
    expect(solved).toMatch(/issue solved/i);
    expect(solved).toContain("1 How to Check, 2 Video, 3 Verification");
    expect(solved).toContain("https://fixflow.example/s/lamp-flicker-ab12");

    const thanks = buildLinqFeedbackThanksText({
      slug: "lamp-flicker-ab12",
      appUrl: "https://fixflow.example",
    });
    expect(thanks).toMatch(/thanks — feedback saved/i);
    expect(thanks).toContain("https://fixflow.example/s/lamp-flicker-ab12");

    expect(parseLinqFeedbackReply("1")).toEqual({
      helpful: ["How to Check"],
    });
    expect(parseLinqFeedbackReply("2, 3")).toEqual({
      helpful: ["Video", "Verification"],
    });
    expect(parseLinqFeedbackReply("The video made it clear")).toEqual({
      helpful: [],
      text: "The video made it clear",
    });
  });

  it("sends an outbound message through the Linq messages endpoint", async () => {
    const fetchImpl = fakeFetch(async () =>
      new Response(
        JSON.stringify({ chat_id: "chat_abc", message: { id: "msg_2" } }),
        { status: 202, headers: { "content-type": "application/json" } },
      ),
    );
    const client = createLinqClient({
      apiKey: "test-linq-key",
      fetchImpl,
    });

    const sent = await client.sendMessage({
      to: "+14155551234",
      text: "FixFlow: Did the light turn on? https://example.com/s/abc",
      idempotencyKey: "reply-evt_1",
    });

    const mock = vi.mocked(fetchImpl);
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.linqapp.com/api/partner/v3/messages");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-linq-key");
    expect(headers["Idempotency-Key"]).toBe("reply-evt_1");
    expect(JSON.parse(String(init.body))).toEqual({
      to: ["+14155551234"],
      message: {
        parts: [
          {
            type: "text",
            value: "FixFlow: Did the light turn on? https://example.com/s/abc",
          },
        ],
      },
    });
    expect(sent).toEqual({ chatId: "chat_abc", messageId: "msg_2" });
  });

  it("throws when the Linq API key is missing or the send fails", async () => {
    const noKey = createLinqClient({
      apiKey: "",
      fetchImpl: fakeFetch(async () => new Response("{}")),
    });
    await expect(
      noKey.sendMessage({ to: "+14155551234", text: "hi" }),
    ).rejects.toThrow(/LINQ_API_V3_API_KEY/);

    const failing = createLinqClient({
      apiKey: "test-key",
      fetchImpl: fakeFetch(async () => new Response("nope", { status: 403 })),
    });
    await expect(
      failing.sendMessage({ to: "+14155551234", text: "hi" }),
    ).rejects.toThrow(/Linq send failed \(403\)/);
  });

  it("exposes Linq 403/2024 as an opt-out send error", async () => {
    const client = createLinqClient({
      apiKey: "test-key",
      fetchImpl: fakeFetch(async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: {
              status: 403,
              code: 2024,
              message: "recipient opted out",
            },
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        ),
      ),
    });

    let caught: unknown;
    try {
      await client.sendMessage({ to: "+14155551234", text: "hi" });
    } catch (error) {
      caught = error;
    }
    expect(isLinqOptOutError(caught)).toBe(true);
    expect((caught as Error).message).toContain("recipient opted out");
  });
});
