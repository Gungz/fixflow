import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  type ActionCtx,
} from "./_generated/server";
import { canonicalizeBoardMarkup, extractVideoGuides } from "../src/lib/board";
import {
  createFirecrawlScraper,
  createFirecrawlSearcher,
} from "../src/lib/firecrawl";
import {
  createLuxorVerifier,
  type VerificationRequest,
} from "../src/lib/luxor";
import {
  createMonidClient,
  createMonidVideoFinder,
} from "../src/lib/monid";
import { createNebiusClient } from "../src/lib/nebius";
import {
  applyStepVideo,
  ensureReceipt,
  extractBranch,
  runTurn,
  type HistoryEvent,
  type ScrapedManual,
  type VerificationContext,
} from "../src/lib/orchestrator";
import {
  planTranscriptVerificationRequest,
  planVerificationRequest,
  type VerificationPlanGenerator,
} from "../src/lib/verification";

function buildStepVideoFinder() {
  const monidKey = process.env.MONID_API_KEY ?? "";
  return monidKey ? createMonidVideoFinder({ apiKey: monidKey }) : undefined;
}

function buildVerificationPlanGenerator(): VerificationPlanGenerator {
  const nebius = createNebiusClient({
    apiKey: process.env.NEBIUS_API_KEY ?? "",
    model: process.env.NEBIUS_MODEL ?? "",
    baseURL: process.env.NEBIUS_BASE_URL || undefined,
  });
  return (messages) => nebius.generateVerificationPlan({ messages });
}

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

  const nebius = createNebiusClient({
    apiKey: process.env.NEBIUS_API_KEY ?? "",
    model: process.env.NEBIUS_MODEL ?? "",
    baseURL: process.env.NEBIUS_BASE_URL || undefined,
  });

  return {
    scrapeUrl,
    searchSources,
    generateBoard: (input: Parameters<typeof nebius.generateBoard>[0]) =>
      nebius.generateBoard(input),
    generateVerificationPlan: buildVerificationPlanGenerator(),
  };
}

function hasLuxorConfig(): boolean {
  const directLuxor = Boolean(
    (process.env.LUXOR_API_KEY ?? process.env.LUXORAI_API_KEY ?? "").trim(),
  );
  const workerUrl = (process.env.LUXOR_WORKER_URL ?? "").trim();
  return directLuxor || Boolean(workerUrl);
}

async function runLuxorRequest(
  ctx: ActionCtx,
  request: VerificationRequest,
): Promise<VerificationContext | null> {
  const directLuxor = Boolean(
    (process.env.LUXOR_API_KEY ?? process.env.LUXORAI_API_KEY ?? "").trim(),
  );
  const workerUrl = (process.env.LUXOR_WORKER_URL ?? "").trim();
  if (!directLuxor && !workerUrl) return null;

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
          };
        })()
      : await createLuxorVerifier({ workerUrl })(request);
    return {
      label: receipt.label,
      value: receipt.value,
      sandboxId: receipt.sandboxId,
    };
  } catch {
    return null;
  }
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
  if (!hasLuxorConfig()) return undefined;

  const request = await planVerificationRequest(
    {
      symptom: input.symptom,
      history: input.history,
      manual: input.manual,
    },
    { generatePlan: input.generatePlan },
  );
  if (!request) return undefined;

  const receipt = await runLuxorRequest(ctx, request);
  if (!receipt) return undefined;

  await ctx.runMutation(internal.sessions.appendEvent, {
    sessionId,
    role: "luxor",
    channel,
    text: `${receipt.label}: ${receipt.value}`,
    luxorRunId: receipt.sandboxId,
  });
  return receipt;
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

      const branch = extractBranch(result.markup);
      const hasBranch = Boolean(branch) && !result.safetyBlocked;
      const agentText =
        branch?.question ??
        (result.safetyBlocked
          ? "Hazard detected — contact a licensed technician."
          : "Diagnosis updated.");

      if (result.fallbackUsed) {
        console.warn("FixFlow board fallback used", {
          sessionId: args.sessionId,
          generationError: result.generationError ?? "unknown",
        });
      }

      await ctx.runMutation(internal.sessions.completeTurn, {
        sessionId: args.sessionId,
        markup: result.markup,
        agentText,
        advanceStep: false,
        manualUrl: result.scrapedUrl,
        manualTitle: result.scrapedTitle,
        manualExcerpt: result.scrapedExcerpt,
        videoStatus: hasBranch ? "pending" : "none",
        videoQuestion: hasBranch ? branch?.question : undefined,
        fallbackUsed: result.fallbackUsed,
        ...(result.generationError
          ? { generationError: result.generationError }
          : {}),
      });

      if (hasBranch && branch) {
        await ctx.scheduler.runAfter(0, internal.actions.resolveStepVideo, {
          sessionId: args.sessionId,
          question: branch.question,
          instruction: branch.instruction || undefined,
        });
      }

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

const MAX_REPLY_LENGTH = 600;

async function runFollowUpTurn(
  ctx: ActionCtx,
  input: {
    sessionId: Id<"sessions">;
    question?: string;
    eventText: string;
    previousAnswer: string;
  },
): Promise<{ markup: string; fallbackUsed: boolean; safetyBlocked: boolean }> {
  const view = await ctx.runQuery(internal.sessions.getForAction, {
    sessionId: input.sessionId,
  });
  if (!view) {
    throw new Error("Session not found");
  }
  if (view.session.status === "resolved") {
    throw new Error("Session is already marked as solved");
  }

  const channel = view.session.source === "linq" ? "linq" : "web";

  await ctx.runMutation(internal.sessions.setGenerating, {
    sessionId: input.sessionId,
    isGenerating: true,
  });

  try {
    await ctx.runMutation(internal.sessions.appendEvent, {
      sessionId: input.sessionId,
      role: "user",
      channel,
      text: input.eventText,
    });

    const history = [
      ...view.events.map((event) => ({
        role: event.role,
        text: event.text,
      })),
      { role: "user" as const, text: input.eventText },
    ];

    const adapters = buildAdapters();
    const previousVideos = extractVideoGuides(view.session.openuiMarkup);
    const result = await runTurn(
      {
        symptom: view.session.title,
        safetyLevel: view.session.safetyLevel,
        history,
      },
      {
        scrapeUrl: adapters.scrapeUrl,
        searchSources: adapters.searchSources,
        generateBoard: adapters.generateBoard,
        verify: async (verifyInput) => {
          const latestUser = [...verifyInput.history]
            .reverse()
            .find((event) => event.role === "user")?.text;
          const verifyText =
            latestUser && !verifyInput.symptom.includes(latestUser)
              ? `${verifyInput.symptom} ${latestUser}`
              : verifyInput.symptom;
          return maybeVerify(ctx, input.sessionId, channel, {
            symptom: verifyText,
            history: verifyInput.history,
            manual: verifyInput.manual,
            generatePlan: adapters.generateVerificationPlan,
          });
        },
      },
    );

    const branch = extractBranch(result.markup);
    const hasBranch = Boolean(branch) && !result.safetyBlocked;
    const agentText =
      branch?.question ??
      (result.safetyBlocked
        ? "Hazard detected — contact a licensed technician."
        : "Diagnosis updated.");

    if (result.fallbackUsed) {
      console.warn("FixFlow board fallback used", {
        sessionId: input.sessionId,
        generationError: result.generationError ?? "unknown",
      });
    }

    await ctx.runMutation(internal.sessions.completeTurn, {
      sessionId: input.sessionId,
      markup: result.markup,
      agentText,
      advanceStep: true,
      manualUrl: result.scrapedUrl,
      manualTitle: result.scrapedTitle,
      manualExcerpt: result.scrapedExcerpt,
      videoStatus: hasBranch ? "pending" : "none",
      videoQuestion: hasBranch ? branch?.question : undefined,
      fallbackUsed: result.fallbackUsed,
      ...(result.generationError
        ? { generationError: result.generationError }
        : {}),
    });

    if (hasBranch && branch) {
      await ctx.scheduler.runAfter(0, internal.actions.resolveStepVideo, {
        sessionId: input.sessionId,
        question: branch.question,
        instruction: branch.instruction || undefined,
        ...(input.question
          ? {
              previousQuestion: input.question,
              previousAnswer: input.previousAnswer,
            }
          : {}),
        ...(previousVideos.length > 0
          ? { excludeVideoUrls: previousVideos.map((video) => video.url) }
          : {}),
      });
    }

    return {
      markup: result.markup,
      fallbackUsed: result.fallbackUsed,
      safetyBlocked: result.safetyBlocked,
    };
  } catch (error) {
    await ctx.runMutation(internal.sessions.setGenerating, {
      sessionId: input.sessionId,
      isGenerating: false,
    });
    throw error;
  }
}

export const submitBranch = action({
  args: {
    sessionId: v.id("sessions"),
    question: v.string(),
    answer: v.string(),
  },
  returns: turnResultValidator,
  handler: async (ctx, args) => {
    const branchText = `${args.answer}: ${args.question}`;
    return runFollowUpTurn(ctx, {
      sessionId: args.sessionId,
      question: args.question,
      eventText: branchText,
      previousAnswer: args.answer,
    });
  },
});

export const submitReply = action({
  args: {
    sessionId: v.id("sessions"),
    question: v.optional(v.string()),
    text: v.string(),
  },
  returns: turnResultValidator,
  handler: async (ctx, args) => {
    const text = args.text.trim();
    if (!text) {
      throw new Error("Reply is required");
    }
    if (text.length > MAX_REPLY_LENGTH) {
      throw new Error("Reply is too long");
    }
    const question = args.question?.trim() || undefined;
    return runFollowUpTurn(ctx, {
      sessionId: args.sessionId,
      question,
      eventText: text,
      previousAnswer: text,
    });
  },
});

export const resolveStepVideo = internalAction({
  args: {
    sessionId: v.id("sessions"),
    question: v.string(),
    instruction: v.optional(v.string()),
    previousQuestion: v.optional(v.string()),
    previousAnswer: v.optional(v.string()),
    excludeVideoUrls: v.optional(v.array(v.string())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const view = await ctx.runQuery(internal.sessions.getForAction, {
      sessionId: args.sessionId,
    });
    if (!view) return null;
    const { session } = view;
    if (
      session.status === "resolved" ||
      session.videoStatus !== "pending" ||
      session.videoQuestion !== args.question
    ) {
      return null;
    }

    const expectedStepIndex = session.currentStepIndex;
    const baseMarkup = session.openuiMarkup;
    const finish = async (videos: Parameters<typeof applyStepVideo>[1]) => {
      const markup = applyStepVideo(baseMarkup, videos);
      const hasVideos = Array.isArray(videos)
        ? videos.length > 0
        : Boolean(videos);
      return await ctx.runMutation(internal.sessions.completeStepVideo, {
        sessionId: args.sessionId,
        question: args.question,
        expectedStepIndex,
        markup,
        videoStatus: hasVideos ? "ready" : "none",
      });
    };

    const branch = extractBranch(baseMarkup);
    if (session.safetyLevel === "call_pro" || !branch) {
      await finish(null);
      return null;
    }

    const finder = buildStepVideoFinder();
    if (!finder) {
      await finish(null);
      return null;
    }

    try {
      const videos = await finder({
        symptom: session.title,
        question: args.question,
        instruction: args.instruction,
        ...(args.previousQuestion && args.previousAnswer
          ? {
              previousAnswer: {
                question: args.previousQuestion,
                answer: args.previousAnswer,
              },
            }
          : {}),
        ...(args.excludeVideoUrls
          ? { excludeUrls: args.excludeVideoUrls }
          : {}),
      });
      const saved = await finish(videos);
      const instruction = (
        args.instruction?.trim() ||
        branch.instruction ||
        ""
      ).trim();
      const transcriptVideos = videos.filter(
        (video) => video.transcript.trim().length > 0,
      );
      if (
        saved &&
        transcriptVideos.length > 0 &&
        instruction &&
        !baseMarkup.includes("VerifyReceipt(") &&
        hasLuxorConfig()
      ) {
        await ctx.scheduler.runAfter(0, internal.actions.resolveStepVerification, {
          sessionId: args.sessionId,
          question: args.question,
          instruction,
          expectedStepIndex,
          videos: transcriptVideos.map((video) => ({
            title: video.title,
            url: video.url,
            note: video.note ?? "",
            transcript: video.transcript.slice(0, 8000),
          })),
        });
      }
    } catch {
      await finish(null);
    }

    return null;
  },
});

export const resolveStepVerification = internalAction({
  args: {
    sessionId: v.id("sessions"),
    question: v.string(),
    instruction: v.string(),
    expectedStepIndex: v.number(),
    videos: v.array(
      v.object({
        title: v.string(),
        url: v.string(),
        note: v.optional(v.string()),
        transcript: v.string(),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const view = await ctx.runQuery(internal.sessions.getForAction, {
      sessionId: args.sessionId,
    });
    if (!view) return null;
    const { session } = view;
    if (
      session.status === "resolved" ||
      session.currentStepIndex !== args.expectedStepIndex ||
      session.videoStatus !== "ready" ||
      session.videoQuestion !== args.question ||
      session.safetyLevel === "call_pro" ||
      session.openuiMarkup.includes("VerifyReceipt(") ||
      !hasLuxorConfig()
    ) {
      return null;
    }

    const instruction = args.instruction.replace(/\s+/g, " ").trim();
    if (!instruction) return null;

    const generatePlan = buildVerificationPlanGenerator();
    for (const video of args.videos) {
      if (!video.transcript.trim()) continue;
      const request = await planTranscriptVerificationRequest(
        {
          symptom: session.title,
          question: args.question,
          instruction,
          video: {
            title: video.title,
            url: video.url,
            transcript: video.transcript,
          },
        },
        { generatePlan },
      );
      if (!request) continue;

      const receipt = await runLuxorRequest(ctx, request);
      if (!receipt) continue;

      const markup = canonicalizeBoardMarkup(
        ensureReceipt(session.openuiMarkup, receipt),
      );
      await ctx.runMutation(internal.sessions.completeStepVerification, {
        sessionId: args.sessionId,
        question: args.question,
        expectedStepIndex: args.expectedStepIndex,
        markup,
        label: receipt.label,
        value: receipt.value,
        sandboxId: receipt.sandboxId,
      });
      return null;
    }

    return null;
  },
});
