import { describe, expect, it, vi } from "vitest";
import {
  buildBoardProvenance,
  manualSourceChip,
  sourceChipsFor,
} from "@/lib/sources";
import {
  extractVideoLinks,
  findCuratedVideo,
  parseVideoUrl,
} from "@/lib/videos";
import { applyStepVideo, ensureVideo, runTurn } from "@/lib/orchestrator";
import { FIXFLOW_SYSTEM_PROMPT } from "@/lib/prompts";

const BOARD = `root = Board([safety, branch])
safety = SafetyBanner("safe", "Check power.")
branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")`;

describe("Phase 5 — source provenance and video guides", () => {
  it("extracts and normalizes YouTube, Vimeo, and direct video links from markdown", () => {
    const markdown =
      "Watch [Fix video](https://youtu.be/VNDfZEKwbAE?t=10) or https://vimeo.com/123456 and https://cdn.example.com/clip.mp4.";
    const videos = extractVideoLinks(markdown);
    expect(videos).toHaveLength(2);
    expect(videos[0]).toMatchObject({
      title: "Fix video",
      url: "https://www.youtube.com/watch?v=VNDfZEKwbAE",
    });
    expect(videos[1].url).toBe("https://vimeo.com/123456");

    expect(
      parseVideoUrl("https://www.youtube.com/shorts/abc123XYZ"),
    ).toMatchObject({
      provider: "youtube",
      embedUrl: "https://www.youtube-nocookie.com/embed/abc123XYZ",
    });
    expect(parseVideoUrl("https://example.com/page")).toMatchObject({
      provider: "link",
    });
    expect(parseVideoUrl("javascript:alert(1)")).toBeNull();
  });

  it("finds curated videos for demo symptoms and ignores unrelated ones", () => {
    expect(findCuratedVideo("Daikin AC blinking E4")?.url).toContain(
      "youtube.com/watch",
    );
    expect(
      findCuratedVideo("My lamp flickers when I switch it on")?.url,
    ).toBe("https://www.youtube.com/watch?v=nIQyVf7zzmw");
    expect(findCuratedVideo("Router light is red")).toBeNull();
  });

  it("builds step source chips from manual, verification, and AI provenance", () => {
    const provenance = buildBoardProvenance({
      title: "Daikin E4 https://example.com/manual",
      manualTitle: "Daikin Manual",
      manualExcerpt: "E4 Actuation of low pressure switch",
      events: [
        {
          role: "luxor",
          text: "Error code E4: E4 Actuation of low pressure switch",
          luxorRunId: "sbx_real_123",
        },
      ],
    });

    const stepChips = sourceChipsFor("step", provenance);
    expect(stepChips.map((chip) => chip.kind)).toEqual([
      "manual",
      "sandbox",
      "ai",
    ]);
    expect(stepChips[0]).toMatchObject({
      label: "Daikin Manual",
      detail: "example.com",
      url: "https://example.com/manual",
      excerpt: "E4 Actuation of low pressure switch",
    });
    expect(stepChips[1]).toMatchObject({
      label: "FixFlow verification",
      detail: "verified Error code E4",
    });
    expect(stepChips[2]).toMatchObject({ label: "AI guidance" });

    expect(sourceChipsFor("safety", provenance)[0]).toMatchObject({
      kind: "safety",
    });
    const receiptChips = sourceChipsFor("receipt", provenance);
    expect(receiptChips.map((chip) => chip.kind)).toEqual([
      "manual",
      "sandbox",
    ]);
    expect(receiptChips[1]).toMatchObject({
      kind: "sandbox",
      detail: "sbx_real_123",
    });
    expect(manualSourceChip({ url: "https://www.example.com/a" })).toMatchObject(
      { label: "example.com" },
    );
  });

  it("keeps the immediate board free of model-invented videos until step video resolution", async () => {
    const boardWithVideo = `root = Board([safety, branch, video])
safety = SafetyBanner("safe", "Check power.")
branch = DiagnosticBranch("Did the light turn on?", "Yes", "No", "Flip the switch once.")
video = VideoGuide("Invented", "https://youtube.com/watch?v=FAKE123456", "")`;
    const generateBoard = vi.fn(async () => boardWithVideo);
    const result = await runTurn(
      {
        symptom: "Daikin AC blinking E4",
        safetyLevel: "caution",
        history: [],
      },
      { scrapeUrl: vi.fn(), generateBoard },
    );

    expect(result.markup).not.toContain("VideoGuide(");
    expect(result.markup).not.toContain("FAKE123456");

    const [{ messages }] = generateBoard.mock.calls[0] as unknown as [
      { messages: Array<{ content: string }> },
    ];
    expect(
      messages.some((message) =>
        message.content.includes("attaches a verified step video"),
      ),
    ).toBe(true);

    const withStepVideo = applyStepVideo(result.markup, {
      title: "Step video",
      url: "https://www.youtube.com/watch?v=VNDfZEKwbAE",
      note: "For: “Did the light turn on?” · Transcript verified via Monid.",
    });
    expect(withStepVideo).toContain(
      "https://www.youtube.com/watch?v=VNDfZEKwbAE",
    );
    expect(withStepVideo.split("\n")[0]).toBe(
      "root = Board([safety, branch, stepVideoGuide])",
    );
  });

  it("scrapes linked manual markdown and returns its title without injecting videos synchronously", async () => {
    const scrapeUrl = vi.fn(async () => ({
      url: "https://example.com/manual",
      title: "Daikin Manual",
      markdown:
        "See [Reset walkthrough](https://www.youtube.com/watch?v=nIQyVf7zzmw) for help.",
    }));
    const result = await runTurn(
      {
        symptom: "Check https://example.com/manual",
        safetyLevel: "safe",
        history: [],
      },
      { scrapeUrl, generateBoard: vi.fn(async () => BOARD) },
    );

    expect(result.scrapedTitle).toBe("Daikin Manual");
    expect(result.markup).not.toContain("VideoGuide(");
    expect(result.markup).not.toContain(
      "https://www.youtube.com/watch?v=nIQyVf7zzmw",
    );
  });

  it("strips invented video guides and appends the verified one", () => {
    const invented = `root = Board([safety, fakeVideo])
safety = SafetyBanner("safe", "Check power.")
fakeVideo = VideoGuide("Invented", "https://youtube.com/watch?v=FAKE123456", "")`;
    const result = ensureVideo(invented, {
      title: "Real video",
      url: "https://www.youtube.com/watch?v=VNDfZEKwbAE",
      note: "Use this.",
    });

    expect(result).not.toContain("FAKE123456");
    expect(result).toContain(
      "https://www.youtube.com/watch?v=VNDfZEKwbAE",
    );
    expect(result).toContain("root = Board([safety, stepVideoGuide])");
    expect(result).toContain("Real video");
  });

  it("documents question instructions, VideoGuide, and source behavior in the system prompt", () => {
    expect(FIXFLOW_SYSTEM_PROMPT).toContain(
      "DiagnosticBranch(question, yesLabel, noLabel, instruction)",
    );
    expect(FIXFLOW_SYSTEM_PROMPT).toContain("HOW TO CHECK");
    expect(FIXFLOW_SYSTEM_PROMPT).toContain("VideoGuide(title, url, note)");
    expect(FIXFLOW_SYSTEM_PROMPT).toContain("never invent");
    expect(FIXFLOW_SYSTEM_PROMPT).toContain("automatically displays the source");
  });
});
