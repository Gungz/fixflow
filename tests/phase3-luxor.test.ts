import { describe, expect, it, vi } from "vitest";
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

  it("detects numeric specs and error codes and builds safe scripts", () => {
    expect(needsSandboxVerification("Daikin AC blinking E4")).toBe(true);
    expect(needsSandboxVerification("How many watts is 120V at 15A?")).toBe(true);
    expect(needsSandboxVerification("Router red light")).toBe(false);

    const load = buildVerificationRequest("How many watts is 120V at 15A?");
    expect(load).not.toBeNull();
    expect(load!.label).toBe("Max load");
    expect(load!.code).toContain("120");
    expect(load!.code).toContain("15");
    expect(load!.code).toContain("print(");

    const code = buildVerificationRequest("Daikin AC blinking E4");
    expect(code).not.toBeNull();
    expect(code!.label).toContain("E4");
    expect(code!.code).toContain("E4");
  });

  it("never interpolates raw user text into generated scripts", () => {
    const request = buildVerificationRequest(
      "Error E4; import os; os.system('rm -rf /')",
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
