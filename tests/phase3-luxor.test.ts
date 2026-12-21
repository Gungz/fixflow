import { spawnSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { getErrorCodeEntry } from "@/lib/error-codes";
import {
  buildVerificationRequest,
  createLuxorVerifier,
  needsSandboxVerification,
} from "@/lib/luxor";
import {
  ensureReceipt,
  normalizeMarkup,
  runTurn,
} from "@/lib/orchestrator";

function fakeFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
) {
  return vi.fn(handler) as unknown as typeof fetch;
}

const BOARD = `root = Board([safety, branch])
safety = SafetyBanner("safe", "Check power.")
branch = DiagnosticBranch("Did the light turn on?", "Yes", "No")`;

describe("Phase 3 — Luxor verification adapter (T8)", () => {
  it("posts code and label to the worker and maps the receipt", async () => {
    const fetchImpl = fakeFetch(async () =>
      new Response(
        JSON.stringify({
          label: "Max load",
          sandbox_id: "sbx_real_123",
          exit_code: 0,
          stdout: "1800\n",
          stderr: "",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const verify = createLuxorVerifier({
      workerUrl: "http://localhost:8787/",
      fetchImpl,
    });

    const receipt = await verify({ label: "Max load", code: "print(120 * 15)" });

    const mock = vi.mocked(fetchImpl);
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:8787/verify");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      label: "Max load",
      code: "print(120 * 15)",
    });
    expect(receipt).toEqual({
      label: "Max load",
      value: "1800",
      sandboxId: "sbx_real_123",
      exitCode: 0,
      stdout: "1800",
      stderr: "",
    });
  });

  it("throws when the worker URL is missing", async () => {
    const verify = createLuxorVerifier({
      workerUrl: "",
      fetchImpl: fakeFetch(async () => new Response("{}")),
    });
    await expectRejection(verify({ label: "x", code: "print(1)" }), /LUXOR_WORKER_URL/);
  });

  it("throws on a non-ok worker response", async () => {
    const verify = createLuxorVerifier({
      workerUrl: "http://localhost:8787",
      fetchImpl: fakeFetch(async () => new Response("down", { status: 502 })),
    });
    await expectRejection(
      verify({ label: "x", code: "print(1)" }),
      /Luxor worker failed \(502\)/,
    );
  });

  it("throws when the sandbox script exits non-zero", async () => {
    const verify = createLuxorVerifier({
      workerUrl: "http://localhost:8787",
      fetchImpl: fakeFetch(async () =>
        new Response(
          JSON.stringify({
            label: "x",
            sandbox_id: "sbx_real_123",
            exit_code: 1,
            stdout: "",
            stderr: "NameError",
          }),
          { status: 200 },
        ),
      ),
    });
    await expectRejection(
      verify({ label: "x", code: "print(nope)" }),
      /exit 1/,
    );
  });

  it("detects numeric specs and manual-backed error codes and builds safe scripts", () => {
    expect(needsSandboxVerification("Daikin AC blinking E4")).toBe(false);
    expect(
      needsSandboxVerification("Daikin AC blinking E4", {
        manual: {
          url: "https://example.com/manual",
          markdown: "| E4 | Actuation of low pressure switch |",
        },
      }),
    ).toBe(true);
    expect(needsSandboxVerification("How many watts is 120V at 15A?")).toBe(true);
    expect(needsSandboxVerification("Router red light")).toBe(false);

    const load = buildVerificationRequest("How many watts is 120V at 15A?");
    expect(load).not.toBeNull();
    expect(load!.label).toBe("Max load");
    expect(load!.code).toContain("120");
    expect(load!.code).toContain("15");
    expect(load!.code).toContain("print(");

    expect(buildVerificationRequest("Daikin AC blinking E4")).toBeNull();
    const code = buildVerificationRequest("Daikin AC blinking E4", {
      manual: {
        url: "https://example.com/manual",
        markdown: "| E4 | Actuation of low pressure switch |",
      },
    });
    expect(code).not.toBeNull();
    expect(code!.label).toContain("E4");
    expect(code!.code).toContain("E4");
  });

  it("does not ship a hardcoded error-code meaning or citation", () => {
    expect(getErrorCodeEntry("E4")).toBeNull();
    const request = buildVerificationRequest("Daikin AC blinking E4");
    expect(request).toBeNull();
  });

  it("validates an error code against scraped manual text when provided", () => {
    const request = buildVerificationRequest("Daikin AC blinking E4", {
      manual: {
        url: "https://example.com/manual",
        title: "Daikin Manual",
        markdown: "Error E4 means outdoor unit fault.",
      },
    });

    expect(request).not.toBeNull();
    expect(request!.basis).toBe("manual");
    expect(request!.label).toBe("Error code E4");
    expect(request!.code).toContain("https://example.com/manual");
    expect(request!.code).toContain("Error E4 means outdoor unit fault.");
    expect(request!.code).toContain("assert code.lower() in haystack");
    expect(request!.code).not.toContain("outdoor unit fault — manual line");
    expect(request!.code.length).toBeLessThanOrEqual(4000);
  });

  it("returns null when the scraped manual does not mention the error code", () => {
    const request = buildVerificationRequest("Daikin AC blinking E4", {
      manual: {
        url: "https://example.com/manual",
        markdown: "General safety instructions only.",
      },
    });

    expect(request).toBeNull();
  });

  it("uses dynamic manual evidence for any error code", () => {
    expect(buildVerificationRequest("Error E9")).toBeNull();

    const request = buildVerificationRequest("Error E9", {
      manual: {
        url: "https://example.com/manual",
        markdown: "E9: drain pump fault.",
      },
    });

    expect(request?.basis).toBe("manual");
    expect(request?.label).toBe("Error code E9");
    expect(request?.code).toContain("E9: drain pump fault.");
    expect(request?.code).toContain("https://example.com/manual");
    expect(request?.code).not.toContain("manual_reference");
  });

  it("generated scripts execute cleanly with python3", () => {
    const probe = spawnSync("python3", ["--version"], { encoding: "utf8" });
    if (probe.error || probe.status !== 0) return;

    const cases = [
      {
        request: buildVerificationRequest("How many watts is 120V at 15A?"),
        expected: "1800",
      },
      {
        request: buildVerificationRequest("Daikin AC blinking E4", {
          manual: {
            url: "https://example.com/manual",
            markdown: "Error E4 means outdoor unit fault.",
          },
        }),
        expected: "Error E4 means outdoor unit fault.",
      },
      {
        request: buildVerificationRequest("Error E9", {
          manual: {
            url: "https://example.com/manual",
            markdown: "E9: drain pump fault.",
          },
        }),
        expected: "E9: drain pump fault.",
      },
    ];

    for (const { request, expected } of cases) {
      expect(request).not.toBeNull();
      const result = spawnSync("python3", ["-c", request!.code], {
        encoding: "utf8",
      });
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(expected);
      if (request!.basis === "manual") {
        expect(result.stdout).toContain("source: https://example.com/manual");
      }
    }
  });

  it("never interpolates raw user text into generated scripts", () => {
    const request = buildVerificationRequest(
      "Error E4; import os; os.system('rm -rf /')",
      {
        manual: {
          url: "https://example.com/manual",
          markdown: "E4: outdoor unit fault.",
        },
      },
    );
    expect(request).not.toBeNull();
    expect(request!.code).not.toContain("rm -rf");
    expect(request!.code).not.toContain("os.system");
  });

  it("injects a real VerifyReceipt into a board that omitted it", () => {
    const markup = ensureReceipt(BOARD, {
      label: "Max load",
      value: "1800",
      sandboxId: "sbx_real_123",
    });

    expect(normalizeMarkup(markup)).toContain("VerifyReceipt(");
    expect(markup).toContain('"Max load"');
    expect(markup).toContain('"1800"');
    expect(markup).toContain('"sbx_real_123"');
    expect(markup).toContain("root = Board([");
    expect(markup).toContain("safety, branch");
  });

  it("passes verification context to the model and returns the receipt", async () => {
    const generateBoard = vi.fn(async () => BOARD);
    const result = await runTurn(
      {
        symptom: "How many watts is 120V at 15A?",
        safetyLevel: "safe",
        history: [{ role: "user", text: "How many watts is 120V at 15A?" }],
        verification: {
          label: "Max load",
          value: "1800",
          sandboxId: "sbx_real_123",
        },
      },
      { scrapeUrl: vi.fn(), generateBoard },
    );

    const [{ messages }] = generateBoard.mock.calls[0] as unknown as [
      { messages: Array<{ role: string; content: string }> },
    ];
    expect(
      messages.some(
        (message) =>
          message.content.includes("sbx_real_123") &&
          message.content.includes("1800") &&
          message.content.includes("VerifyReceipt"),
      ),
    ).toBe(true);
    expect(result.markup).toContain('VerifyReceipt("Max load", "1800", "sbx_real_123")');
  });
});

async function expectRejection(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toThrow(pattern);
}
