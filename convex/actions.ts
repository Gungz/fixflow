import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, type ActionCtx } from "./_generated/server";
import { extractVideoGuide } from "../src/lib/board";
import {
  createFirecrawlScraper,
  createFirecrawlSearcher,
} from "../src/lib/firecrawl";
import { createLuxorVerifier } from "../src/lib/luxor";
import {
  createMonidClient,
  createMonidVideoFinder,
} from "../src/lib/monid";
import { createNebiusClient } from "../src/lib/nebius";
import {
  extractBranchQuestion,
  runTurn,
  type HistoryEvent,
  type ScrapedManual,
  type VerificationContext,
} from "../src/lib/orchestrator";
import {
  planVerificationRequest,
  type VerificationPlanGenerator,
} from "../src/lib/verification";

function buildAdapters() {
  const firecrawlKey = process.env.FIRECRAWL_API_KEY ?? "";
  const monidKey = process.env.MONID_API_KEY ?? "";
  const firecrawlScrape = createFirecrawlScraper({ apiKey: firecrawlKey });
  const firecrawlSearch = createFirecrawlSearcher({ apiKey: firecrawlKey });
  const monid = monidKey ? createMonidClient({ apiKey: monidKey }) : null;

  const scrapeUrl = async (url: string) => {
    try {
      return await firecrawlScrape(url);
    } catch (error) {
      if (!monid) throw error;
      return monid.fetchPage(url);
    }
  };

  const searchSources = async (
    query: string,
    options?: { categories?: string[] },
  ) => {
    try {
      const results = await firecrawlSearch(query, options);
      if (results.length > 0 || !monid) return results;
    } catch (error) {
      if (!monid) throw error;
    }
    return monid ? monid.searchWeb(query) : [];
  };

  const findVideoGuide = monidKey
    ? createMonidVideoFinder({ apiKey: monidKey })
    : undefined;

  const nebius = createNebiusClient({
    apiKey: process.env.NEBIUS_API_KEY ?? "",
    model: process.env.NEBIUS_MODEL ?? "",
    baseURL: process.env.NEBIUS_BASE_URL || undefined,
  });

  return {
    scrapeUrl,
    searchSources,
    findVideoGuide,
    generateBoard: (input: Parameters<typeof nebius.generateBoard>[0]) =>
      nebius.generateBoard(input),
    generateVerificationPlan: (messages: Parameters<typeof nebius.generateVerificationPlan>[0]["messages"]) =>
      nebius.generateVerificationPlan({ messages }),
  };
}

async function maybeVerify(
  ctx: ActionCtx,
  sessionId: Id<"sessions">,
  channel: "web" | "linq",
  input: {
    symptom: string;
    history: HistoryEvent[];
    manual?: ScrapedManual | null;
    generatePlan: VerificationPlanGenerator;
  },
): Promise<VerificationContext | undefined> {
  const directLuxor = Boolean(
    (process.env.LUXOR_API_KEY ?? process.env.LUXORAI_API_KEY ?? "").trim(),
  );
  const workerUrl = process.env.LUXOR_WORKER_URL ?? "";
  if (!directLuxor && !workerUrl) return undefined;

  const request = await planVerificationRequest(
    {
      symptom: input.symptom,
      history: input.history,
      manual: input.manual,
    },
    { generatePlan: input.generatePlan },
  );
  if (!request) return undefined;

  try {
    const receipt = directLuxor
      ? await (async () => {
          const result = await ctx.runAction(internal.luxorNode.verifySandbox, {
            label: request.label,
            code: request.code,
          });
          const stdout = result.stdout.trim();
          const stderr = result.stderr.trim();
          if (result.exitCode !== 0) {
            throw new Error(
              `Luxor verification failed (exit ${result.exitCode})${stderr ? `: ${stderr}` : ""}`,
            );
          }
          if (!result.sandboxId) {
            throw new Error("Luxor verification returned no sandbox_id");
          }
          if (!stdout) {
            throw new Error("Luxor verification produced no output");
          }
          return {
            label: result.label || request.label,
            value: stdout,
            sandboxId: result.sandboxId,
            exitCode: result.exitCode,
            stdout,
            stderr,
          };
        })()
      : await createLuxorVerifier({ workerUrl })(request);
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
      const adapters = buildAdapters();
      const result = await runTurn(
        {
          symptom: view.session.title,
          safetyLevel: view.session.safetyLevel,
          history: view.events.map((event) => ({
            role: event.role,
            text: event.text,
          })),
        },
        {
          scrapeUrl: adapters.scrapeUrl,
          searchSources: adapters.searchSources,
          findVideoGuide: adapters.findVideoGuide,
          generateBoard: adapters.generateBoard,
          verify: async (verifyInput) => {
            const latestUser = [...verifyInput.history]
              .reverse()
              .find((event) => event.role === "user")?.text;
            const verifyText =
              latestUser && !verifyInput.symptom.includes(latestUser)
                ? `${verifyInput.symptom} ${latestUser}`
                : verifyInput.symptom;
            return maybeVerify(ctx, args.sessionId, channel, {
              symptom: verifyText,
              history: verifyInput.history,
              manual: verifyInput.manual,
              generatePlan: adapters.generateVerificationPlan,
            });
          },
        },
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
        manualExcerpt: result.scrapedExcerpt,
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

      const adapters = buildAdapters();
      const result = await runTurn(
        {
          symptom: view.session.title,
          safetyLevel: view.session.safetyLevel,
          history,
          existingVideo: extractVideoGuide(view.session.openuiMarkup),
        },
        {
          scrapeUrl: adapters.scrapeUrl,
          searchSources: adapters.searchSources,
          findVideoGuide: adapters.findVideoGuide,
          generateBoard: adapters.generateBoard,
          verify: async (verifyInput) => {
            const latestUser = [...verifyInput.history]
              .reverse()
              .find((event) => event.role === "user")?.text;
            const verifyText =
              latestUser && !verifyInput.symptom.includes(latestUser)
                ? `${verifyInput.symptom} ${latestUser}`
                : verifyInput.symptom;
            return maybeVerify(ctx, args.sessionId, channel, {
              symptom: verifyText,
              history: verifyInput.history,
              manual: verifyInput.manual,
              generatePlan: adapters.generateVerificationPlan,
            });
          },
        },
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
        manualExcerpt: result.scrapedExcerpt,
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
