import { describe, expect, it } from "vitest";
import { detectFirstUrl } from "@/lib/url";

describe("Phase 2 — URL detection (T7)", () => {
  it("returns null when there is no URL", () => {
    expect(detectFirstUrl("Daikin AC blinking E4")).toBeNull();
  });

  it("finds an http(s) URL and trims trailing punctuation", () => {
    expect(
      detectFirstUrl("Daikin E4 manual: https://example.com/manual.pdf."),
    ).toBe("https://example.com/manual.pdf");
    expect(
      detectFirstUrl("(see https://example.com/support/daikin)"),
    ).toBe("https://example.com/support/daikin");
  });

  it("ignores non-http schemes", () => {
    expect(detectFirstUrl("ftp://example.com/file.pdf")).toBeNull();
    expect(detectFirstUrl("javascript:alert(1)")).toBeNull();
  });

  it("returns the first URL when several are present", () => {
    expect(
      detectFirstUrl(
        "see https://a.example/manual and https://b.example/support",
      ),
    ).toBe("https://a.example/manual");
  });
});
