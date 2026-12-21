import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, type ActionCtx } from "./_generated/server";
import { createFirecrawlScraper } from "../src/lib/firecrawl";
import {
  buildVerificationRequest,
  createLuxorVerifier,
} from "../src/lib/luxor";
import { createNebiusClient } from "../src/lib/nebius";
import {
  extractBranchQuestion,
  runTurn,
  type RunTurnAdapters,
  type VerificationContext,
} from "../src/lib/orchestrator";

function buildAdapters(): RunTurnAdapters {
  const scrapeUrl = createFirecrawlScraper({
    apiKey: process.env.FIRECRAWL_API_KEY ?? "",
  });
  const nebius = createNebiusClient({
    apiKey: process.env.NEBIUS_API_KEY ?? "",
    model: process.env.NEBIUS_MODEL ?? "",
    baseURL: process.env.NEBIUS_BASE_URL || undefined,
  });

  return {
    scrapeUrl,
    generateBoard: (input) => nebius.generateBoard(input),
  };
}

async function maybeVerify(
  ctx: ActionCtx,
  sessionId: Id<"sessions">,
  text: string,
  channel: "web" | "linq",
): Promise<VerificationContext | undefined> {
  const workerUrl = process.env.LUXOR_WORKER_URL ?? "";
  if (!workerUrl) return undefined;
  const request = buildVerificationRequest(text);
  if (!request) return undefined;

  try {
    const verify = createLuxorVerifier({ workerUrl });
    const receipt = await verify(request);
    await ctx.runMutation(internal.sessions.appendEvent, {
      sessionId,
      role: "luxor",
      channel,
      text: `${receipt.label}: ${receipt.value}`,
      luxorRunId: receipt.sandboxId,
    });
    return {
      label: receipt.label,
      value: receipt.value,
      sandboxId: receipt.sandboxId,
    };
  } catch {
    return undefined;
  }
}

const turnResultValidator = v.object({
  markup: v.string(),
  fallbackUsed: v.boolean(),
  safetyBlocked: v.boolean(),
});

export const startDiagnosis = action({
  args: { sessionId: v.id("sessions") },
  returns: turnResultValidator,
  handler: async (ctx, args) => {
    const view = await ctx.runQuery(internal.sessions.getForAction, {
      sessionId: args.sessionId,
    });
    if (!view) {
      throw new Error("Session not found");
    }

    await ctx.runMutation(internal.sessions.setGenerating, {
      sessionId: args.sessionId,
      isGenerating: true,
    });

    try {
      const channel = view.session.source === "linq" ? "linq" : "web";
      const verification =
        view.session.safetyLevel === "call_pro"
          ? undefined
          : await maybeVerify(
              ctx,
              args.sessionId,
              view.session.title,
              channel,
            );

      const result = await runTurn(
        {
          symptom: view.session.title,
          safetyLevel: view.session.safetyLevel,
          history: view.events.map((event) => ({
            role: event.role,
            text: event.text,
          })),
          verification,
        },
        buildAdapters(),
      );

      const agentText =
        extractBranchQuestion(result.markup) ??
        (result.safetyBlocked
          ? "Hazard detected — contact a licensed technician."
          : "Diagnosis updated.");

      await ctx.runMutation(internal.sessions.completeTurn, {
        sessionId: args.sessionId,
        markup: result.markup,
        agentText,
        advanceStep: false,
        manualUrl: result.scrapedUrl,
        manualTitle: result.scrapedTitle,
      });

      return {
        markup: result.markup,
        fallbackUsed: result.fallbackUsed,
        safetyBlocked: result.safetyBlocked,
      };
    } catch (error) {
      await ctx.runMutation(internal.sessions.setGenerating, {
        sessionId: args.sessionId,
        isGenerating: false,
      });
      throw error;
    }
  },
});

export const submitBranch = action({
  args: {
    sessionId: v.id("sessions"),
    question: v.string(),
    answer: v.string(),
  },
  returns: turnResultValidator,
  handler: async (ctx, args) => {
    const view = await ctx.runQuery(internal.sessions.getForAction, {
      sessionId: args.sessionId,
    });
    if (!view) {
      throw new Error("Session not found");
    }

    const channel = view.session.source === "linq" ? "linq" : "web";
    const branchText = `${args.answer}: ${args.question}`;

    await ctx.runMutation(internal.sessions.setGenerating, {
      sessionId: args.sessionId,
      isGenerating: true,
    });

    try {
      await ctx.runMutation(internal.sessions.appendEvent, {
        sessionId: args.sessionId,
        role: "user",
        channel,
        text: branchText,
      });

      const history = [
        ...view.events.map((event) => ({
          role: event.role,
          text: event.text,
        })),
        { role: "user" as const, text: branchText },
      ];

      const verification =
        view.session.safetyLevel === "call_pro"
          ? undefined
          : await maybeVerify(
              ctx,
              args.sessionId,
              `${view.session.title} ${branchText}`,
              channel,
            );

      const result = await runTurn(
        {
          symptom: view.session.title,
          safetyLevel: view.session.safetyLevel,
          history,
          verification,
        },
        buildAdapters(),
      );

      const agentText =
        extractBranchQuestion(result.markup) ??
        (result.safetyBlocked
          ? "Hazard detected — contact a licensed technician."
          : "Diagnosis updated.");

      await ctx.runMutation(internal.sessions.completeTurn, {
        sessionId: args.sessionId,
        markup: result.markup,
        agentText,
        advanceStep: true,
        manualUrl: result.scrapedUrl,
        manualTitle: result.scrapedTitle,
      });

      return {
        markup: result.markup,
        fallbackUsed: result.fallbackUsed,
        safetyBlocked: result.safetyBlocked,
      };
    } catch (error) {
      await ctx.runMutation(internal.sessions.setGenerating, {
        sessionId: args.sessionId,
        isGenerating: false,
      });
      throw error;
    }
  },
});
