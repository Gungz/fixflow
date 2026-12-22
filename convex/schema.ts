import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  sessions: defineTable({
    slug: v.string(),
    source: v.union(v.literal("web"), v.literal("linq")),
    linqThreadId: v.optional(v.string()),
    title: v.string(),
    safetyLevel: v.union(
      v.literal("safe"),
      v.literal("caution"),
      v.literal("call_pro"),
    ),
    status: v.union(
      v.literal("diagnosing"),
      v.literal("repairing"),
      v.literal("resolved"),
    ),
    currentStepIndex: v.number(),
    toolsChecked: v.array(v.string()),
    openuiMarkup: v.string(),
    manualUrl: v.optional(v.string()),
    manualTitle: v.optional(v.string()),
    manualExcerpt: v.optional(v.string()),
    videoStatus: v.optional(
      v.union(v.literal("pending"), v.literal("ready"), v.literal("none")),
    ),
    videoQuestion: v.optional(v.string()),
    isGenerating: v.optional(v.boolean()),
    fallbackUsed: v.optional(v.boolean()),
    generationError: v.optional(v.string()),
    solvedAt: v.optional(v.number()),
    feedbackHelpful: v.optional(v.array(v.string())),
    feedbackText: v.optional(v.string()),
    feedbackSubmittedAt: v.optional(v.number()),
    feedbackSkippedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_linq_thread", ["linqThreadId"]),

  events: defineTable({
    sessionId: v.id("sessions"),
    role: v.union(v.literal("user"), v.literal("agent"), v.literal("luxor")),
    channel: v.union(v.literal("web"), v.literal("linq")),
    text: v.string(),
    luxorRunId: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_session", ["sessionId"]),

  linqWebhookEvents: defineTable({
    eventId: v.string(),
    createdAt: v.number(),
  }).index("by_event_id", ["eventId"]),
});
