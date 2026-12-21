"use node";

import {
  LuxorSandbox,
  stderrText,
  stdoutText,
} from "@luxorai/sandbox";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";

const MAX_STDOUT_CHARS = 2000;
const MAX_STDERR_CHARS = 500;

export const verifySandbox = internalAction({
  args: {
    label: v.string(),
    code: v.string(),
  },
  handler: async (_ctx, args) => {
    const authToken =
      (process.env.LUXOR_API_KEY ?? "").trim() ||
      (process.env.LUXORAI_API_KEY ?? "").trim();
    if (!authToken) {
      throw new Error("LUXOR_API_KEY is not configured");
    }

    const sandbox = new LuxorSandbox({ authToken });
    const session = await sandbox.create({
      name: "fixflow-verify",
      maxDurationMs: 120_000,
      waitTimeoutMs: 180_000,
    });

    try {
      const result = await session.exec("python3", {
        args: ["-c", args.code],
        timeoutMs: 60_000,
      });
      return {
        label: args.label,
        sandboxId: session.id,
        exitCode: result.exitCode,
        stdout: stdoutText(result).slice(0, MAX_STDOUT_CHARS),
        stderr: stderrText(result).slice(0, MAX_STDERR_CHARS),
      };
    } finally {
      await session.close().catch(() => {});
    }
  },
});
