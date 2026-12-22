import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { v } from "convex/values";
import {
  buildInitialMarkup,
  inferSafetyLevel,
  randomSuffix,
  slugBase,
} from "./lib";
import schema from "./schema";

const MAX_SYMPTOM_LENGTH = 600;
const MAX_EVENTS = 500;
export const FEEDBACK_HELPFUL_OPTIONS = [
  "How to Check",
  "Video",
  "Verification",
  "Other",
] as const;
const MAX_FEEDBACK_LENGTH = 600;
const sessionViewValidator = v.object({
  session: schema.doc("sessions"),
  events: v.array(schema.doc("events")),
});

export const create = mutation({
  args: {
    symptom: v.string(),
    source: v.union(v.literal("web"), v.literal("linq")),
    linqThreadId: v.optional(v.string()),
  },
  returns: v.object({
    slug: v.string(),
    sessionId: v.id("sessions"),
  }),
  handler: async (ctx, args) => {
    const title = args.symptom.replace(/\s+/g, " ").trim();
    if (!title) {
      throw new Error("Symptom is required");
    }
    if (title.length > MAX_SYMPTOM_LENGTH) {
      throw new Error("Symptom is too long");
    }

    const base = slugBase(title);
    let slug = `${base}-${randomSuffix()}`;
    let attempt = 0;
    while (
      await ctx.db
        .query("sessions")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .first()
    ) {
      attempt += 1;
      slug = `${base}-${randomSuffix()}${attempt > 1 ? `-${attempt}` : ""}`;
    }

    const now = Date.now();
    const safetyLevel = inferSafetyLevel(title);
    const channel = args.source === "linq" ? "linq" : "web";

    const sessionId = await ctx.db.insert("sessions", {
      slug,
      source: args.source,
      ...(args.linqThreadId ? { linqThreadId: args.linqThreadId } : {}),
      title,
      safetyLevel,
      status: "diagnosing",
      currentStepIndex: 0,
      toolsChecked: [],
      openuiMarkup: buildInitialMarkup(title, safetyLevel),
      isGenerating: false,
      createdAt: now,
    });

    await ctx.db.insert("events", {
      sessionId,
      role: "user",
      channel,
      text: title,
      createdAt: now,
    });

    return { slug, sessionId };
  },
});

export const getBySlug = query({
  args: { slug: v.string() },
  returns: v.union(sessionViewValidator, v.null()),
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();
    if (!session) return null;

    const events = await ctx.db
      .query("events")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .take(MAX_EVENTS);

    return { session, events };
  },
});

export const getByThread = query({
  args: { linqThreadId: v.string() },
  returns: v.union(sessionViewValidator, v.null()),
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_linq_thread", (q) =>
        q.eq("linqThreadId", args.linqThreadId),
      )
      .order("desc")
      .first();
    if (!session) return null;

    const events = await ctx.db
      .query("events")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .take(MAX_EVENTS);

    return { session, events };
  },
});

export const toggleTool = mutation({
  args: {
    sessionId: v.id("sessions"),
    tool: v.string(),
  },
  returns: v.array(v.string()),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    const tool = args.tool.trim();
    if (!tool) {
      throw new Error("Tool name is required");
    }

    const toolsChecked = session.toolsChecked.includes(tool)
      ? session.toolsChecked.filter((item) => item !== tool)
      : [...session.toolsChecked, tool];

    await ctx.db.patch(session._id, { toolsChecked });
    return toolsChecked;
  },
});

export const getForAction = internalQuery({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;
    const events = await ctx.db
      .query("events")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .take(MAX_EVENTS);
    return { session, events };
  },
});

export const setGenerating = internalMutation({
  args: { sessionId: v.id("sessions"), isGenerating: v.boolean() },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return;
    await ctx.db.patch(args.sessionId, { isGenerating: args.isGenerating });
  },
});

export const completeTurn = internalMutation({
  args: {
    sessionId: v.id("sessions"),
    markup: v.string(),
    agentText: v.string(),
    advanceStep: v.boolean(),
    manualUrl: v.optional(v.string()),
    manualTitle: v.optional(v.string()),
    manualExcerpt: v.optional(v.string()),
    videoStatus: v.optional(
      v.union(v.literal("pending"), v.literal("ready"), v.literal("none")),
    ),
    videoQuestion: v.optional(v.string()),
    fallbackUsed: v.optional(v.boolean()),
    generationError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    if (session.status === "resolved") {
      return;
    }
    const currentStepIndex = args.advanceStep
      ? session.currentStepIndex + 1
      : session.currentStepIndex;
    await ctx.db.patch(args.sessionId, {
      openuiMarkup: args.markup,
      currentStepIndex,
      isGenerating: false,
      fallbackUsed: args.fallbackUsed ?? false,
      generationError: args.fallbackUsed ? args.generationError : undefined,
      ...(args.videoStatus ? { videoStatus: args.videoStatus } : {}),
      ...(args.videoQuestion ? { videoQuestion: args.videoQuestion } : {}),
      ...(args.manualUrl ? { manualUrl: args.manualUrl } : {}),
      ...(args.manualTitle ? { manualTitle: args.manualTitle } : {}),
      ...(args.manualExcerpt ? { manualExcerpt: args.manualExcerpt } : {}),
      ...(args.advanceStep ? { status: "repairing" as const } : {}),
    });
    await ctx.db.insert("events", {
      sessionId: args.sessionId,
      role: "agent",
      channel: session.source === "linq" ? "linq" : "web",
      text: args.agentText,
      createdAt: Date.now(),
    });
  },
});

export const completeStepVideo = internalMutation({
  args: {
    sessionId: v.id("sessions"),
    question: v.string(),
    expectedStepIndex: v.number(),
    markup: v.string(),
    videoStatus: v.union(v.literal("ready"), v.literal("none")),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return false;
    // Ignore stale background lookups if the user already moved to a new step
    // or marked the issue as solved.
    if (
      session.status === "resolved" ||
      session.videoStatus !== "pending" ||
      session.videoQuestion !== args.question ||
      session.currentStepIndex !== args.expectedStepIndex
    ) {
      return false;
    }
    await ctx.db.patch(args.sessionId, {
      openuiMarkup: args.markup,
      videoStatus: args.videoStatus,
    });
    return true;
  },
});

export const completeStepVerification = internalMutation({
  args: {
    sessionId: v.id("sessions"),
    question: v.string(),
    expectedStepIndex: v.number(),
    markup: v.string(),
    label: v.string(),
    value: v.string(),
    sandboxId: v.string(),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return false;
    if (
      session.status === "resolved" ||
      session.currentStepIndex !== args.expectedStepIndex ||
      session.videoStatus !== "ready" ||
      session.videoQuestion !== args.question ||
      session.openuiMarkup.includes("VerifyReceipt(")
    ) {
      return false;
    }
    await ctx.db.patch(args.sessionId, { openuiMarkup: args.markup });
    await ctx.db.insert("events", {
      sessionId: args.sessionId,
      role: "luxor",
      channel: session.source === "linq" ? "linq" : "web",
      text: `${args.label}: ${args.value}`,
      luxorRunId: args.sandboxId,
      createdAt: Date.now(),
    });
    return true;
  },
});

export const markSolved = mutation({
  args: { sessionId: v.id("sessions") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    if (session.status === "resolved") {
      return false;
    }

    const now = Date.now();
    const channel = session.source === "linq" ? "linq" : "web";
    const cancelPendingVideo = session.videoStatus === "pending";
    await ctx.db.patch(args.sessionId, {
      status: "resolved",
      solvedAt: now,
      isGenerating: false,
      ...(cancelPendingVideo
        ? { videoStatus: "none" as const, videoQuestion: undefined }
        : {}),
    });
    await ctx.db.insert("events", {
      sessionId: args.sessionId,
      role: "user",
      channel,
      text: "Marked issue as solved",
      createdAt: now,
    });
    return true;
  },
});

export const submitFeedback = mutation({
  args: {
    sessionId: v.id("sessions"),
    helpful: v.array(v.string()),
    text: v.optional(v.string()),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    if (session.status !== "resolved") {
      throw new Error("Mark the issue as solved before sending feedback");
    }

    const allowed = new Set<string>(FEEDBACK_HELPFUL_OPTIONS);
    const helpful = Array.from(new Set(args.helpful));
    for (const option of helpful) {
      if (!allowed.has(option)) {
        throw new Error(`Invalid feedback option: ${option}`);
      }
    }

    const text = (args.text ?? "").replace(/\s+/g, " ").trim();
    if (text.length > MAX_FEEDBACK_LENGTH) {
      throw new Error("Feedback is too long");
    }

    const now = Date.now();
    const channel = session.source === "linq" ? "linq" : "web";
    await ctx.db.patch(args.sessionId, {
      feedbackHelpful: helpful,
      feedbackText: text || undefined,
      feedbackSubmittedAt: now,
      feedbackSkippedAt: undefined,
    });
    if (helpful.length > 0 || text) {
      await ctx.db.insert("events", {
        sessionId: args.sessionId,
        role: "user",
        channel,
        text: `Shared feedback: ${[...helpful, ...(text ? [text] : [])].join(" · ")}`,
        createdAt: now,
      });
    }
    return true;
  },
});

export const skipFeedback = mutation({
  args: { sessionId: v.id("sessions") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    if (session.status !== "resolved" || session.feedbackSubmittedAt) {
      return false;
    }
    await ctx.db.patch(args.sessionId, {
      feedbackSkippedAt: Date.now(),
    });
    return true;
  },
});

export const reopenSession = mutation({
  args: { sessionId: v.id("sessions") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    if (session.status !== "resolved") {
      return false;
    }

    const now = Date.now();
    const channel = session.source === "linq" ? "linq" : "web";
    await ctx.db.patch(args.sessionId, {
      status: session.currentStepIndex > 0 ? "repairing" : "diagnosing",
      solvedAt: undefined,
      feedbackSkippedAt: undefined,
      isGenerating: false,
    });
    await ctx.db.insert("events", {
      sessionId: args.sessionId,
      role: "user",
      channel,
      text: "Reopened diagnosis",
      createdAt: now,
    });
    return true;
  },
});

export const claimWebhookEvent = internalMutation({
  args: { eventId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("linqWebhookEvents")
      .withIndex("by_event_id", (q) => q.eq("eventId", args.eventId))
      .first();
    if (existing) return false;
    await ctx.db.insert("linqWebhookEvents", {
      eventId: args.eventId,
      createdAt: Date.now(),
    });
    return true;
  },
});

export const appendEvent = internalMutation({
  args: {
    sessionId: v.id("sessions"),
    role: v.union(v.literal("user"), v.literal("agent"), v.literal("luxor")),
    channel: v.union(v.literal("web"), v.literal("linq")),
    text: v.string(),
    luxorRunId: v.optional(v.string()),
  },
  returns: v.id("events"),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    return await ctx.db.insert("events", {
      sessionId: args.sessionId,
      role: args.role,
      channel: args.channel,
      text: args.text,
      ...(args.luxorRunId ? { luxorRunId: args.luxorRunId } : {}),
      createdAt: Date.now(),
    });
  },
});
