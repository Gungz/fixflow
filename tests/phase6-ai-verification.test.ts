import { describe, expect, it, vi } from "vitest";
import {
  parseTranscriptVerificationPlan,
  parseVerificationPlan,
  planTranscriptVerificationRequest,
  planVerificationRequest,
  shouldAskAiForVerification,
} from "@/lib/verification";

describe("Phase 6 — generic AI-constructed verification requests", () => {
  it("keeps deterministic verification ahead of the AI planner", async () => {
    const generatePlan = vi.fn(async () => '{"needed":false}');

    const request = await planVerificationRequest(
      {
        symptom: "Daikin AC blinking E4",
        manual: {
          url: "https://example.com/manual",
          markdown: "Error E4 means outdoor unit fault.",
        },
      },
      { generatePlan },
    );

    expect(request?.basis).toBe("manual");
    expect(request?.label).toBe("Error code E4");
    expect(generatePlan).not.toHaveBeenCalled();

    const unsourced = await planVerificationRequest(
      { symptom: "Daikin AC blinking E4" },
      { generatePlan },
    );
    expect(unsourced).toBeNull();
    expect(generatePlan).not.toHaveBeenCalled();
  });

  it("asks the AI planner for generic manual-backed verification", async () => {
    const generatePlan = vi.fn(
      async () =>
        JSON.stringify({
          needed: true,
          label: "Fuse rating",
          code: "print('Fuse rating: 15A (manual: https://example.com/manual)')",
        }),
    );

    const request = await planVerificationRequest(
      {
        symptom: "What fuse does the manual specify? https://example.com/manual",
        manual: {
          url: "https://example.com/manual",
          title: "Device Manual",
          markdown: "Fuse rating: 15A.",
        },
      },
      { generatePlan },
    );

    expect(request).toEqual({
      label: "Fuse rating",
      code: "print('Fuse rating: 15A (manual: https://example.com/manual)')",
      basis: "ai",
    });
    expect(generatePlan).toHaveBeenCalledTimes(1);
    const [messages] = generatePlan.mock.calls[0] as unknown as [
      Array<{ role: string; content: string }>,
    ];
    expect(messages[0].content).toContain("JSON");
    expect(
      messages.some((message) => message.content.includes("Fuse rating: 15A.")),
    ).toBe(true);
  });

  it("skips the AI planner when there is no verification cue", () => {
    expect(
      shouldAskAiForVerification({
        symptom: "Check this manual https://example.com/manual",
      }),
    ).toBe(false);
    expect(
      shouldAskAiForVerification({ symptom: "Router light is red" }),
    ).toBe(false);
    expect(
      shouldAskAiForVerification({ symptom: "How many watts is 120V at 15A?" }),
    ).toBe(true);
  });

  it("parses fenced JSON and rejects unsafe or missing plans", () => {
    expect(
      parseVerificationPlan(
        '```json\n{"needed":true,"label":"Load","code":"print(1800)"}\n```',
      ),
    ).toEqual({ label: "Load", code: "print(1800)", basis: "ai" });

    expect(parseVerificationPlan('{"needed":false}')).toBeNull();
    expect(parseVerificationPlan("not json")).toBeNull();
    expect(
      parseVerificationPlan(
        '{"needed":true,"label":"Bad","code":"import os\\nprint(os.listdir())"}',
      ),
    ).toBeNull();
    expect(
      parseVerificationPlan(
        '{"needed":true,"label":"No output","code":"x = 1"}',
      ),
    ).toBeNull();
  });

  it("returns null instead of throwing when the planner fails", async () => {
    const request = await planVerificationRequest(
      {
        symptom: "What fuse does the manual specify?",
        manual: {
          url: "https://example.com/manual",
          markdown: "Fuse rating: 15A.",
        },
      },
      {
        generatePlan: vi.fn(async () => {
          throw new Error("planner unavailable");
        }),
      },
    );

    expect(request).toBeNull();
  });
});

describe("Transcript-backed how-to-check verification", () => {
  const transcript =
    "Turn off the lamp, then plug a working lamp into another outlet and check if it flickers. If it stays steady, the lamp is fine.";

  it("builds a validated Luxor script from an LLM comparison and exact transcript quotes", async () => {
    const generatePlan = vi.fn(
      async () =>
        JSON.stringify({
          matches: true,
          label: "Outlet check shown in video",
          summary:
            "Video shows moving the lamp to another outlet and checking for flicker.",
          evidence: [
            "plug a working lamp into another outlet and check if it flickers",
          ],
        }),
    );

    const request = await planTranscriptVerificationRequest(
      {
        symptom: "My lamp flickers when I switch it on",
        question: "Does the lamp flicker on another outlet?",
        instruction:
          "Plug a working lamp into another outlet and watch for 30 seconds.",
        video: {
          title: "How to check an outlet for flickering lights",
          url: "https://www.youtube.com/watch?v=outletVid1",
          transcript,
        },
      },
      { generatePlan },
    );

    expect(request?.basis).toBe("transcript");
    expect(request?.label).toBe("Outlet check shown in video");
    expect(request?.code).toContain("print(");
    expect(request?.code).toContain("assert norm(quote) in haystack");
    expect(request?.code).toContain("outletVid1");
    expect(request?.code.length).toBeLessThanOrEqual(4000);

    const [messages] = generatePlan.mock.calls[0] as unknown as [
      Array<{ role: string; content: string }>,
    ];
    expect(
      messages.some((message) =>
        message.content.includes(
          "Plug a working lamp into another outlet and watch for 30 seconds.",
        ),
      ),
    ).toBe(true);
    expect(
      messages.some((message) => message.content.includes(transcript)),
    ).toBe(true);
  });

  it("rejects plans whose evidence quote is not in the transcript", async () => {
    const request = await planTranscriptVerificationRequest(
      {
        symptom: "My lamp flickers",
        question: "Does the lamp flicker on another outlet?",
        instruction:
          "Plug a working lamp into another outlet and watch for 30 seconds.",
        video: {
          title: "Outlet check",
          url: "https://www.youtube.com/watch?v=outletVid1",
          transcript,
        },
      },
      {
        generatePlan: vi.fn(async () =>
          JSON.stringify({
            matches: true,
            label: "Outlet check",
            summary: "Video shows the check.",
            evidence: ["unscrew the outlet and test the live wires"],
          }),
        ),
      },
    );

    expect(request).toBeNull();
    expect(
      parseTranscriptVerificationPlan(
        JSON.stringify({
          matches: true,
          label: "Outlet check",
          summary: "Video shows the check.",
          evidence: ["plug a working lamp into another outlet"],
        }),
        transcript,
      ),
    ).toMatchObject({
      label: "Outlet check",
      evidence: ["plug a working lamp into another outlet"],
    });
  });

  it("returns null when the LLM says the transcript does not match", async () => {
    const request = await planTranscriptVerificationRequest(
      {
        symptom: "My lamp flickers",
        question: "Does the lamp flicker on another outlet?",
        instruction:
          "Plug a working lamp into another outlet and watch for 30 seconds.",
        video: {
          title: "Bread baking",
          url: "https://www.youtube.com/watch?v=breadVid12",
          transcript,
        },
      },
      {
        generatePlan: vi.fn(async () =>
          JSON.stringify({ matches: false }),
        ),
      },
    );

    expect(request).toBeNull();
    expect(
      parseTranscriptVerificationPlan(
        JSON.stringify({ matches: false }),
        transcript,
      ),
    ).toBeNull();
  });
});
