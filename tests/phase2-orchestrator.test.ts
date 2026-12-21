import { describe, expect, it, vi } from "vitest";
import {
  isLikelyValidBoard,
  normalizeMarkup,
  runTurn,
} from "@/lib/orchestrator";
import { FIXFLOW_SYSTEM_PROMPT } from "@/lib/prompts";

const VALID_BOARD = `root = Board([safety, branch])
safety = SafetyBanner("safe", "Check the breaker.")
branch = DiagnosticBranch("Did it reset?", "Yes", "No")`;

describe("Phase 2 — system prompt and orchestrator", () => {
  it("enforces the 5 components, Board root, safety, one branch, and no invented sandbox ids", () => {
    for (const term of [
      "Board",
      "SafetyBanner",
      "DiagnosticBranch",
      "ToolsChecklist",
      "StepTimer",
      "VerifyReceipt",
      "VideoGuide",
      "call_pro",
      "licensed",
      "AT MOST one",
      "sandboxId",
    ]) {
      expect(FIXFLOW_SYSTEM_PROMPT).toContain(term);
    }
  });

  it("normalizes fenced OpenUI Lang output", () => {
    expect(
      normalizeMarkup("```openui-lang\n" + VALID_BOARD + "\n```"),
    ).toBe(VALID_BOARD);
    expect(isLikelyValidBoard(VALID_BOARD)).toBe(true);
    expect(isLikelyValidBoard("Here is a long explanation...")).toBe(false);
  });

  it("runs a normal turn with the system prompt and conversation history (T3)", async () => {
    const scrapeUrl = vi.fn();
    const generateBoard = vi.fn(async () => VALID_BOARD);

    const result = await runTurn(
      {
        symptom: "Router light is red",
        safetyLevel: "safe",
        history: [
          { role: "user", text: "Router light is red" },
          { role: "agent", text: "Is the breaker tripped?" },
          { role: "user", text: "No: Is the breaker tripped?" },
        ],
      },
      { scrapeUrl, generateBoard },
    );

    expect(result).toMatchObject({ markup: VALID_BOARD, fallbackUsed: false });
    expect(scrapeUrl).not.toHaveBeenCalled();
    expect(generateBoard).toHaveBeenCalledTimes(1);

    const [{ messages }] = generateBoard.mock.calls[0] as unknown as [
      { messages: Array<{ role: string; content: string }> },
    ];
    expect(messages[0]).toEqual({
      role: "system",
      content: FIXFLOW_SYSTEM_PROMPT,
    });
    expect(
      messages.some(
        (message) =>
          message.role === "assistant" &&
          message.content.includes("Is the breaker tripped?"),
      ),
    ).toBe(true);
    expect(
      messages.some(
        (message) =>
          message.role === "user" &&
          message.content.includes("No: Is the breaker tripped?"),
      ),
    ).toBe(true);
  });

  it("scrapes a URL in the symptom and passes manual context to the model (T7)", async () => {
    const scrapeUrl = vi.fn(async () => ({
      url: "https://example.com/manual",
      title: "Daikin Manual",
      markdown: "Error E4 means outdoor unit fault.",
    }));
    const generateBoard = vi.fn(async () => VALID_BOARD);

    const result = await runTurn(
      {
        symptom: "Daikin E4 https://example.com/manual",
        safetyLevel: "caution",
        history: [
          { role: "user", text: "Daikin E4 https://example.com/manual" },
        ],
      },
      { scrapeUrl, generateBoard },
    );

    expect(scrapeUrl).toHaveBeenCalledWith("https://example.com/manual");
    expect(result.scrapedUrl).toBe("https://example.com/manual");
    expect(result.fallbackUsed).toBe(false);

    const [{ messages }] = generateBoard.mock.calls[0] as unknown as [
      { messages: Array<{ role: string; content: string }> },
    ];
    expect(
      messages.some((message) =>
        message.content.includes("Error E4 means outdoor unit fault."),
      ),
    ).toBe(true);
    expect(
      messages.some((message) =>
        message.content.includes("https://example.com/manual"),
      ),
    ).toBe(true);
  });

  it("continues without manual context when scraping fails", async () => {
    const scrapeUrl = vi.fn(async () => {
      throw new Error("Firecrawl scrape failed (403)");
    });
    const generateBoard = vi.fn(async () => VALID_BOARD);

    const result = await runTurn(
      {
        symptom: "Check https://example.com/manual",
        safetyLevel: "safe",
        history: [
          { role: "user", text: "Check https://example.com/manual" },
        ],
      },
      { scrapeUrl, generateBoard },
    );

    expect(result.fallbackUsed).toBe(false);
    expect(result.scrapeError).toContain("403");
    expect(generateBoard).toHaveBeenCalledTimes(1);
  });

  it("halts DIY steps with a call_pro SafetyBanner for hazards without calling the model (T6)", async () => {
    const scrapeUrl = vi.fn();
    const generateBoard = vi.fn();

    const result = await runTurn(
      {
        symptom: "Gas smell near the water heater",
        safetyLevel: "call_pro",
        history: [
          { role: "user", text: "Gas smell near the water heater" },
        ],
      },
      { scrapeUrl, generateBoard },
    );

    expect(result.safetyBlocked).toBe(true);
    expect(result.markup).toContain('SafetyBanner("call_pro"');
    expect(result.markup).toMatch(/licensed technician/i);
    expect(result.markup).not.toContain("DiagnosticBranch");
    expect(generateBoard).not.toHaveBeenCalled();
    expect(scrapeUrl).not.toHaveBeenCalled();
  });

  it("falls back to a safe board when the model returns non-OpenUI text", async () => {
    const result = await runTurn(
      {
        symptom: "Router red light",
        safetyLevel: "safe",
        history: [{ role: "user", text: "Router red light" }],
      },
      {
        scrapeUrl: vi.fn(),
        generateBoard: vi.fn(
          async () => "Unplug the router and wait five minutes.",
        ),
      },
    );

    expect(result.fallbackUsed).toBe(true);
    expect(result.markup).toContain("root = Board(");
    expect(result.markup).toContain("SafetyBanner");
    expect(result.markup).toContain("DiagnosticBranch");
  });

  it("falls back when the model request throws", async () => {
    const result = await runTurn(
      {
        symptom: "Router red light",
        safetyLevel: "safe",
        history: [],
      },
      {
        scrapeUrl: vi.fn(),
        generateBoard: vi.fn(async () => {
          throw new Error("Nebius request failed (503)");
        }),
      },
    );

    expect(result.fallbackUsed).toBe(true);
    expect(result.generationError).toContain("503");
    expect(result.markup).toContain("root = Board(");
  });
});
