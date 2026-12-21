/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.*s", "!./**/*.test.*"]);

describe("Phase 1 — Convex sessions and schema", () => {
  it("creates a web session with a unique slug, initial board, and user event (T1)", async () => {
    const t = convexTest({ schema, modules });

    const result = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "web",
    });

    expect(result.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(result.slug).toContain("daikin");
    expect(result.sessionId).toBeTruthy();

    const view = await t.query(api.sessions.getBySlug, {
      slug: result.slug,
    });

    expect(view).not.toBeNull();
    expect(view!.session.title).toBe("Daikin AC blinking E4");
    expect(view!.session.source).toBe("web");
    expect(view!.session.status).toBe("diagnosing");
    expect(view!.session.currentStepIndex).toBe(0);
    expect(view!.session.toolsChecked).toEqual([]);
    expect(["safe", "caution", "call_pro"]).toContain(
      view!.session.safetyLevel,
    );
    expect(view!.session.openuiMarkup).toContain("SafetyBanner");
    expect(view!.session.openuiMarkup).toContain("Board(");
    expect(view!.events).toHaveLength(1);
    expect(view!.events[0]).toMatchObject({
      role: "user",
      channel: "web",
      text: "Daikin AC blinking E4",
    });
  });

  it("generates distinct slugs for identical symptoms", async () => {
    const t = convexTest({ schema, modules });

    const first = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "web",
    });
    const second = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "web",
    });

    expect(first.slug).not.toBe(second.slug);

    const firstView = await t.query(api.sessions.getBySlug, {
      slug: first.slug,
    });
    const secondView = await t.query(api.sessions.getBySlug, {
      slug: second.slug,
    });

    expect(firstView?.session._id).toBe(first.sessionId);
    expect(secondView?.session._id).toBe(second.sessionId);
  });

  it("rejects an empty symptom", async () => {
    const t = convexTest({ schema, modules });

    await expect(
      t.mutation(api.sessions.create, {
        symptom: "   ",
        source: "web",
      }),
    ).rejects.toThrow(/symptom/i);
  });

  it("creates a Linq session and finds it by thread id via the by_linq_thread index", async () => {
    const t = convexTest({ schema, modules });

    const result = await t.mutation(api.sessions.create, {
      symptom: "Router power light is red",
      source: "linq",
      linqThreadId: "thread_abc123",
    });

    const byThread = await t.query(api.sessions.getByThread, {
      linqThreadId: "thread_abc123",
    });
    expect(byThread?.session._id).toBe(result.sessionId);
    expect(byThread?.session.source).toBe("linq");
    expect(byThread?.session.linqThreadId).toBe("thread_abc123");

    const view = await t.query(api.sessions.getBySlug, {
      slug: result.slug,
    });
    expect(view?.events[0]).toMatchObject({
      role: "user",
      channel: "linq",
      text: "Router power light is red",
    });

    const missing = await t.query(api.sessions.getByThread, {
      linqThreadId: "thread_missing",
    });
    expect(missing).toBeNull();
  });

  it("persists checked tools across queries (T4)", async () => {
    const t = convexTest({ schema, modules });

    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Outlet has no power",
      source: "web",
    });

    await t.mutation(api.sessions.toggleTool, {
      sessionId,
      tool: "Multimeter",
    });
    await t.mutation(api.sessions.toggleTool, {
      sessionId,
      tool: "Screwdriver",
    });

    let view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.toolsChecked).toEqual(["Multimeter", "Screwdriver"]);

    await t.mutation(api.sessions.toggleTool, {
      sessionId,
      tool: "Multimeter",
    });

    view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.session.toolsChecked).toEqual(["Screwdriver"]);
  });

  it("appends events and returns them in chronological order", async () => {
    const t = convexTest({ schema, modules });

    const { sessionId, slug } = await t.mutation(api.sessions.create, {
      symptom: "Daikin AC blinking E4",
      source: "web",
    });

    await t.mutation(internal.sessions.appendEvent, {
      sessionId,
      role: "agent",
      channel: "web",
      text: "Did the breaker reset?",
    });
    await t.mutation(internal.sessions.appendEvent, {
      sessionId,
      role: "luxor",
      channel: "web",
      text: "Verified voltage drop",
      luxorRunId: "sbx_verify_123",
    });

    const view = await t.query(api.sessions.getBySlug, { slug });
    expect(view?.events.map((event) => event.role)).toEqual([
      "user",
      "agent",
      "luxor",
    ]);
    expect(view?.events[2].luxorRunId).toBe("sbx_verify_123");
  });

  it("returns null for an unknown slug", async () => {
    const t = convexTest({ schema, modules });

    const view = await t.query(api.sessions.getBySlug, {
      slug: "does-not-exist",
    });
    expect(view).toBeNull();
  });
});
