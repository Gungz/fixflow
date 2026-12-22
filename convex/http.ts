import { httpRouter } from "convex/server";
import { api, internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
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
} from "../src/lib/linq";
import { extractBranch } from "../src/lib/orchestrator";

const http = httpRouter();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

http.route({
  path: "/webhooks/linq",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      headers[key] = value;
    });
    const secret = process.env.LINQ_WEBHOOK_SECRET ?? "";

    let payload: unknown;
    try {
      payload = verifyLinqWebhook(rawBody, headers, secret);
    } catch {
      return jsonResponse({ error: "invalid signature" }, 401);
    }

    const event = parseLinqWebhook(payload);
    if (!event) {
      return jsonResponse({ ok: true, ignored: true });
    }
    if (event.eventType !== "message.received") {
      return jsonResponse({ ok: true, ignored: true });
    }
    if (event.direction === "outbound" || event.isGroup) {
      return jsonResponse({ ok: true, ignored: true });
    }
    if (!event.chatId || !event.senderHandle || !event.text) {
      return jsonResponse({ error: "missing message fields" }, 400);
    }

    const eventId = event.eventId || request.headers.get("webhook-id") || "";
    if (!eventId) {
      return jsonResponse({ error: "missing event id" }, 400);
    }

    const fresh = await ctx.runMutation(internal.sessions.claimWebhookEvent, {
      eventId,
    });
    if (!fresh) {
      return jsonResponse({ ok: true, duplicate: true });
    }

    if (isOptOutMessage(event.text)) {
      return jsonResponse({ ok: true, ignored: true });
    }

    const existing = await ctx.runQuery(api.sessions.getByThread, {
      linqThreadId: event.chatId,
    });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    let sessionId;
    let slug: string;
    let markup: string;
    let replyText: string | null = null;

    if (!existing) {
      const created = await ctx.runMutation(api.sessions.create, {
        symptom: event.text,
        source: "linq",
        linqThreadId: event.chatId,
      });
      sessionId = created.sessionId;
      slug = created.slug;
      const result = await ctx.runAction(api.actions.startDiagnosis, {
        sessionId,
      });
      markup = result.markup;
    } else {
      sessionId = existing.session._id;
      slug = existing.session.slug;
      markup = existing.session.openuiMarkup;

      if (existing.session.status === "resolved") {
        if (isSolvedMessage(event.text)) {
          replyText = buildLinqSolvedReplyText({ slug, appUrl });
        } else {
          const feedback = parseLinqFeedbackReply(event.text);
          try {
            await ctx.runMutation(api.sessions.submitFeedback, {
              sessionId,
              helpful: feedback.helpful,
              ...(feedback.text ? { text: feedback.text } : {}),
            });
            replyText = buildLinqFeedbackThanksText({ slug, appUrl });
          } catch {
            replyText =
              "FixFlow: Couldn't save that feedback. Reply 1 How to Check, 2 Video, 3 Verification, or a shorter note.";
          }
        }
      } else if (isSolvedMessage(event.text)) {
        await ctx.runMutation(api.sessions.markSolved, { sessionId });
        replyText = buildLinqSolvedReplyText({ slug, appUrl });
      } else {
        const branch = extractBranch(markup);
        const normalized = event.text.trim().toLowerCase();
        const yesLabel = branch?.yesLabel.toLowerCase() ?? "";
        const noLabel = branch?.noLabel.toLowerCase() ?? "";
        const isYes =
          branch !== null &&
          (normalized === yesLabel ||
            normalized === "yes" ||
            normalized === "y");
        const isNo =
          branch !== null &&
          (normalized === noLabel ||
            normalized === "no" ||
            normalized === "n");

        if (branch && (isYes || isNo)) {
          const answer = isYes ? branch.yesLabel : branch.noLabel;
          const result = await ctx.runAction(api.actions.submitBranch, {
            sessionId,
            question: branch.question,
            answer,
          });
          markup = result.markup;
        } else {
          const result = await ctx.runAction(api.actions.submitReply, {
            sessionId,
            question: branch?.question,
            text: event.text,
          });
          markup = result.markup;
        }
      }
    }

    const finalReplyText =
      replyText ?? buildLinqReplyText({ slug, markup, appUrl });
    const linqApiKey = process.env.LINQ_API_V3_API_KEY ?? "";

    if (linqApiKey) {
      try {
        const linq = createLinqClient({ apiKey: linqApiKey });
        await linq.sendMessage({
          to: event.senderHandle,
          text: finalReplyText,
          idempotencyKey: `reply-${eventId}`,
        });
      } catch (error) {
        // Linq 403/2024 means the recipient opted out. Do not retry or treat it
        // as a delivery failure; acknowledge the webhook so Linq stops retrying.
        if (isLinqOptOutError(error)) {
          return jsonResponse({ ok: true, suppressed: true, slug });
        }
        return jsonResponse({ ok: false, error: "reply delivery failed", slug }, 502);
      }
    }

    return jsonResponse({ ok: true, slug });
  }),
});

export default http;
