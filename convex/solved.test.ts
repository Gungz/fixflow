/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.*s", "!./**/*.test.*"]);

const BOARD = `root = Board([safety, branch])
safety = SafetyBanner("safe", "Check power.")
branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")`;

describe("Solved state and feedback", () => {
  it("marks a session solved, cancels pending video updates, and reopens it", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "web",
    });

    await t.mutation(internal.sessions.completeTurn, {
      sessionId,
      markup: BOARD,
      agentText: "Did the light turn on?",
      advanceStep: false,
      videoStatus: "pending",
      videoQuestion: "Did the light turn on?",
    });

    expect(
      await t.mutation(api.sessions.markSolved, { sessionId }),
    ).toBe(true);
    expect(
      await t.mutation(api.sessions.markSolved, { sessionId }),
    ).toBe(false);

    let view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.status).toBe("resolved");
    expect(view?.session.solvedAt).toBeTypeOf("number");
    expect(view?.session.videoStatus).toBe("none");
    expect(view?.session.videoQuestion).toBeUndefined();
    expect(view?.events.at(-1)).toMatchObject({
      role: "user",
      channel: "web",
      text: "Marked issue as solved",
    });

    const videoSaved = await t.mutation(internal.sessions.completeStepVideo, {
      sessionId,
      question: "Did the light turn on?",
      expectedStepIndex: 0,
      markup: `root = Board([safety])\nsafety = SafetyBanner("safe", "Changed.")`,
      videoStatus: "ready",
    });
    expect(videoSaved).toBe(false);

    await t.mutation(internal.sessions.completeTurn, {
      sessionId,
      markup: `root = Board([safety])\nsafety = SafetyBanner("safe", "Changed.")`,
      agentText: "Should not replace the board",
      advanceStep: true,
    });

    view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.openuiMarkup).toBe(BOARD);
    expect(view?.session.status).toBe("resolved");

    expect(
      await t.mutation(api.sessions.reopenSession, { sessionId }),
    ).toBe(true);
    view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.status).toBe("diagnosing");
    expect(view?.session.solvedAt).toBeUndefined();
    expect(view?.session.openuiMarkup).toBe(BOARD);
    expect(view?.events.at(-1)?.text).toBe("Reopened diagnosis");
  });

  it("validates and stores solved feedback, and lets the user skip it", async () => {
    const t = convexTest({ schema, modules });
    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Lamp flickers",
      source: "web",
    });

    await expect(
      t.mutation(api.sessions.submitFeedback, {
        sessionId,
        helpful: ["How to Check"],
      }),
    ).rejects.toThrow(/solved/i);

    await t.mutation(api.sessions.markSolved, { sessionId });

    expect(
      await t.mutation(api.sessions.skipFeedback, { sessionId }),
    ).toBe(true);
    let view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.feedbackSkippedAt).toBeTypeOf("number");

    await expect(
      t.mutation(api.sessions.submitFeedback, {
        sessionId,
        helpful: ["Unknown"],
      }),
    ).rejects.toThrow(/invalid feedback option/i);
    await expect(
      t.mutation(api.sessions.submitFeedback, {
        sessionId,
        helpful: [],
        text: "x".repeat(601),
      }),
    ).rejects.toThrow(/too long/i);

    expect(
      await t.mutation(api.sessions.submitFeedback, {
        sessionId,
        helpful: ["How to Check", "How to Check", "Video"],
        text: "  Clear steps.  ",
      }),
    ).toBe(true);

    view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.feedbackHelpful).toEqual(["How to Check", "Video"]);
    expect(view?.session.feedbackText).toBe("Clear steps.");
    expect(view?.session.feedbackSubmittedAt).toBeTypeOf("number");
    expect(view?.session.feedbackSkippedAt).toBeUndefined();
    expect(
      await t.mutation(api.sessions.skipFeedback, { sessionId }),
    ).toBe(false);
    expect(view?.events.at(-1)?.text).toBe(
      "Shared feedback: How to Check · Video · Clear steps.",
    );
  });
});
