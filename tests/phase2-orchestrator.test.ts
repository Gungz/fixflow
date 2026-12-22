import { describe, expect, it, vi } from "vitest";
import {
  canonicalizeBoardMarkup,
  extractVideoGuide,
} from "@/lib/board";
import {
  buildRepairSourceQuery,
  extractSourceExcerpt,
  isLikelyValidBoard,
  normalizeMarkup,
  pickRepairSource,
  runTurn,
  shouldAutoSearchRepairSource,
} from "@/lib/orchestrator";
import { BOARD_RETRY_MESSAGE, FIXFLOW_SYSTEM_PROMPT } from "@/lib/prompts";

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

  it("synthesizes a canonical root when the model omits Board([...])", () => {
    const rootless = `safety = SafetyBanner("call_pro", "Stop and call a licensed technician.")
branch = DiagnosticBranch("Did it reset?", "Yes", "No", "Press reset once.")`;

    const normalized = normalizeMarkup(rootless);
    expect(normalized.split("\n")[0]).toBe(
      "root = Board([safety, branch])",
    );
    expect(isLikelyValidBoard(normalized)).toBe(true);

    const withProse = `Here is your board:

\`\`\`openui-lang
${VALID_BOARD}
\`\`\`

Stay safe.`;
    expect(normalizeMarkup(withProse)).toBe(VALID_BOARD);
  });

  it("resolves root references that use component type names or mismatched casing", () => {
    const typeRoot = `root = Board([SafetyBanner, DiagnosticBranch, ToolsChecklist])
safety = SafetyBanner("safe", "Unplug it.")
branch = DiagnosticBranch("Does it move?", "Yes", "No")
tools = ToolsChecklist(["Hex key"])`;

    const canonical = canonicalizeBoardMarkup(typeRoot);
    expect(canonical.split("\n")[0]).toBe(
      "root = Board([safety, branch, tools])",
    );
    expect(canonical).toContain("SafetyBanner(");
    expect(canonical).toContain("DiagnosticBranch(");
    expect(canonical).toContain("ToolsChecklist(");
    expect(normalizeMarkup(typeRoot).split("\n")[0]).toBe(
      "root = Board([safety, branch, tools])",
    );
    expect(isLikelyValidBoard(typeRoot)).toBe(true);

    const caseMismatch = `root = Board([safetyBanner, diagnosticBranch])
safety = SafetyBanner("safe", "Unplug it.")
branch = DiagnosticBranch("Does it move?", "Yes", "No")`;
    expect(canonicalizeBoardMarkup(caseMismatch).split("\n")[0]).toBe(
      "root = Board([safety, branch])",
    );
  });

  it("rebuilds the root from all valid statements when root references are unknown", () => {
    const typoRoot = `root = Board([saftey, brnch])
safety = SafetyBanner("safe", "Unplug it.")
branch = DiagnosticBranch("Does it move?", "Yes", "No")
tools = ToolsChecklist(["Hex key"])`;

    const canonical = canonicalizeBoardMarkup(typoRoot);
    expect(canonical.split("\n")[0]).toBe(
      "root = Board([safety, branch, tools])",
    );
    expect(canonical).toContain("SafetyBanner(");
    expect(canonical).toContain("DiagnosticBranch(");
    expect(canonical).toContain("ToolsChecklist(");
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

  it("discovers a repair source with Firecrawl search and scrapes the best manual", async () => {
    const searchSources = vi.fn(async () => [
      {
        url: "https://www.youtube.com/watch?v=abc123",
        title: "Daikin E4 video",
      },
      {
        url: "https://example.com/daikin-service-manual.pdf",
        title: "Daikin Service Manual — E4 error code",
        description: "Error E4 troubleshooting table",
      },
    ]);
    const scrapeUrl = vi.fn(async () => ({
      url: "https://example.com/daikin-service-manual.pdf",
      title: "Daikin Service Manual",
      markdown: "| Outdoor Unit | E4 | Actuation of low pressure switch |",
    }));
    const generateBoard = vi.fn(async () => VALID_BOARD);

    const result = await runTurn(
      {
        symptom: "Daikin AC blinking E4",
        safetyLevel: "caution",
        history: [{ role: "user", text: "Daikin AC blinking E4" }],
      },
      { scrapeUrl, searchSources, generateBoard },
    );

    expect(searchSources).toHaveBeenCalledWith(
      "Daikin AC blinking E4 service manual",
    );
    expect(scrapeUrl).toHaveBeenCalledWith(
      "https://example.com/daikin-service-manual.pdf",
    );
    expect(result.scrapedUrl).toBe(
      "https://example.com/daikin-service-manual.pdf",
    );
    expect(result.scrapedTitle).toBe("Daikin Service Manual");
    expect(result.scrapedExcerpt).toContain("E4");
    expect(result.scrapedExcerpt).toContain("low pressure switch");

    const [{ messages }] = generateBoard.mock.calls[0] as unknown as [
      { messages: Array<{ role: string; content: string }> },
    ];
    expect(
      messages.some(
        (message) =>
          message.content.includes("Actuation of low pressure switch") &&
          message.content.includes(
            "https://example.com/daikin-service-manual.pdf",
          ),
      ),
    ).toBe(true);
  });

  it("skips scraped candidates that do not mention the error code", async () => {
    const searchSources = vi.fn(async () => [
      {
        url: "https://example.com/first.pdf",
        title: "Daikin Service Manual E4",
        description: "Error E4 troubleshooting",
      },
      {
        url: "https://example.com/second.pdf",
        title: "Daikin Service Manual E4",
        description: "Error E4 troubleshooting",
      },
    ]);
    const scrapeUrl = vi
      .fn()
      .mockResolvedValueOnce({
        url: "https://example.com/first.pdf",
        title: "First PDF",
        markdown: "Biodiversity report with unrelated content.",
      })
      .mockResolvedValueOnce({
        url: "https://example.com/second.pdf",
        title: "Second PDF",
        markdown: "| Outdoor Unit | E4 | Actuation of low pressure sensor |",
      });
    const generateBoard = vi.fn(async () => VALID_BOARD);

    const result = await runTurn(
      {
        symptom: "Daikin AC blinking E4",
        safetyLevel: "caution",
        history: [{ role: "user", text: "Daikin AC blinking E4" }],
      },
      { scrapeUrl, searchSources, generateBoard },
    );

    expect(scrapeUrl).toHaveBeenCalledTimes(2);
    expect(scrapeUrl).toHaveBeenNthCalledWith(1, "https://example.com/first.pdf");
    expect(scrapeUrl).toHaveBeenNthCalledWith(
      2,
      "https://example.com/second.pdf",
    );
    expect(result.scrapedUrl).toBe("https://example.com/second.pdf");
    expect(result.scrapedExcerpt).toContain("Actuation of low pressure sensor");
  });

  it("skips repeat repair-source searches on follow-up branch turns", async () => {
    const searchSources = vi.fn(async () => []);
    const generateBoard = vi.fn(async () => VALID_BOARD);

    await runTurn(
      {
        symptom: "Daikin AC blinking E4",
        safetyLevel: "caution",
        history: [
          { role: "user", text: "Daikin AC blinking E4" },
          { role: "agent", text: "Did the light turn on?" },
          { role: "user", text: "No: Did the light turn on?" },
        ],
      },
      { scrapeUrl: vi.fn(), searchSources, generateBoard },
    );

    expect(searchSources).not.toHaveBeenCalled();
  });

  it("builds repair-source queries and extracts dynamic excerpts", () => {
    expect(shouldAutoSearchRepairSource("Daikin AC blinking E4")).toBe(true);
    expect(shouldAutoSearchRepairSource("Router light is red")).toBe(false);
    expect(buildRepairSourceQuery("Daikin AC blinking E4")).toBe(
      "Daikin AC blinking E4 service manual",
    );
    expect(buildRepairSourceQuery("My lamp flickers")).toBe(
      "My lamp flickers repair manual",
    );
    expect(buildRepairSourceQuery("Daikin E4 service manual")).toBe(
      "Daikin E4 service manual",
    );

    expect(
      pickRepairSource(
        [
          { url: "https://youtube.com/watch?v=1", title: "Video" },
          {
            url: "https://example.com/manual.pdf",
            title: "Service Manual",
          },
        ],
        "Daikin E4",
      )?.url,
    ).toBe("https://example.com/manual.pdf");

    expect(
      extractSourceExcerpt(
        "| Outdoor Unit | E4 | Actuation of low pressure switch |",
        "Daikin E4",
      ),
    ).toContain("Actuation of low pressure switch");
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
    const generateBoard = vi.fn(
      async () => "Unplug the router and wait five minutes.",
    );
    const result = await runTurn(
      {
        symptom: "Router red light",
        safetyLevel: "safe",
        history: [{ role: "user", text: "Router red light" }],
      },
      {
        scrapeUrl: vi.fn(),
        generateBoard,
      },
    );

    expect(result.fallbackUsed).toBe(true);
    expect(result.generationError).toBe("Model returned invalid board markup");
    expect(generateBoard).toHaveBeenCalledTimes(2);
    expect(result.markup).toContain("root = Board(");
    expect(result.markup).toContain("SafetyBanner");
    expect(result.markup).toContain("DiagnosticBranch");
    expect(result.markup).toContain("The AI guide failed. Is it better or worse now?");
    expect(result.markup).toContain(
      "Tap an answer to retry the AI guide, or type what changed in your own words.",
    );
  });

  it("retries once after invalid markup and succeeds", async () => {
    const generateBoard = vi
      .fn()
      .mockResolvedValueOnce("Unplug the router and wait five minutes.")
      .mockResolvedValueOnce(VALID_BOARD);

    const result = await runTurn(
      {
        symptom: "Router red light",
        safetyLevel: "safe",
        history: [{ role: "user", text: "Router red light" }],
      },
      { scrapeUrl: vi.fn(), generateBoard },
    );

    expect(result).toMatchObject({
      markup: VALID_BOARD,
      fallbackUsed: false,
    });
    expect(generateBoard).toHaveBeenCalledTimes(2);
    const secondCall = generateBoard.mock.calls[1] as unknown as [
      { messages: Array<{ role: string; content: string }> },
    ];
    expect(secondCall[0].messages.at(-1)).toEqual({
      role: "user",
      content: BOARD_RETRY_MESSAGE,
    });
  });

  it("retries once after a model request error and succeeds", async () => {
    const generateBoard = vi
      .fn()
      .mockRejectedValueOnce(new Error("Nebius request failed (503)"))
      .mockResolvedValueOnce(VALID_BOARD);

    const result = await runTurn(
      {
        symptom: "Router red light",
        safetyLevel: "safe",
        history: [{ role: "user", text: "Router red light" }],
      },
      { scrapeUrl: vi.fn(), generateBoard },
    );

    expect(result).toMatchObject({
      markup: VALID_BOARD,
      fallbackUsed: false,
    });
    expect(result.generationError).toBeUndefined();
    expect(generateBoard).toHaveBeenCalledTimes(2);
  });

  it("normalizes board component order and drops duplicate component types", () => {
    const unordered = `root = Board([video, tools, branch, safety, receipt, extraBranch])
video = VideoGuide("Walkthrough", "https://www.youtube.com/watch?v=abc123XYZ", "Verified")
tools = ToolsChecklist(["Screwdriver"])
branch = DiagnosticBranch("Did it reset?", "Yes", "No")
safety = SafetyBanner("caution", "Unplug it first.")
receipt = VerifyReceipt("Max load", "1800", "sbx_real_123")
extraBranch = DiagnosticBranch("Duplicate?", "Yes", "No")`;

    const canonical = canonicalizeBoardMarkup(unordered);
    expect(canonical.split("\n")[0]).toBe(
      "root = Board([safety, branch, tools, receipt, video])",
    );
    expect(canonical).not.toContain("extraBranch");
    expect(canonical.indexOf("SafetyBanner(")).toBeLessThan(
      canonical.indexOf("DiagnosticBranch("),
    );
    expect(canonical.indexOf("DiagnosticBranch(")).toBeLessThan(
      canonical.indexOf("ToolsChecklist("),
    );
    expect(canonical.indexOf("ToolsChecklist(")).toBeLessThan(
      canonical.indexOf("VerifyReceipt("),
    );
    expect(canonical.indexOf("VerifyReceipt(")).toBeLessThan(
      canonical.indexOf("VideoGuide("),
    );

    expect(
      extractVideoGuide(canonical),
    ).toEqual({
      title: "Walkthrough",
      url: "https://www.youtube.com/watch?v=abc123XYZ",
      note: "Verified",
    });
  });

  it("falls back when the model request throws", async () => {
    const generateBoard = vi.fn(async () => {
      throw new Error("Nebius request failed (503)");
    });
    const result = await runTurn(
      {
        symptom: "Router red light",
        safetyLevel: "safe",
        history: [],
      },
      {
        scrapeUrl: vi.fn(),
        generateBoard,
      },
    );

    expect(result.fallbackUsed).toBe(true);
    expect(result.generationError).toContain("503");
    expect(result.markup).toContain("root = Board(");
    expect(generateBoard).toHaveBeenCalledTimes(2);
  });
});
