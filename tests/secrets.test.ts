import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));

const REQUIRED_ENV_KEYS = [
  "CONVEX_DEPLOYMENT",
  "NEXT_PUBLIC_CONVEX_URL",
  "NEBIUS_API_KEY",
  "NEBIUS_BASE_URL",
  "NEBIUS_MODEL",
  "LINQ_API_V3_API_KEY",
  "LINQ_PHONE_NUMBER",
  "LINQ_WEBHOOK_SECRET",
  "LUXOR_API_KEY",
  "LUXORAI_API_KEY",
  "LUXOR_WORKER_URL",
  "FIRECRAWL_API_KEY",
  "NEXT_PUBLIC_APP_URL",
];

const SECRET_PATTERNS = [
  /linq_[A-Za-z0-9]{12,}/,
  /fc-[a-f0-9]{16,}/,
  /sk-[A-Za-z0-9_-]{20,}/,
  /(?:NEBIUS_API_KEY|LINQ_API_V3_API_KEY|LINQ_WEBHOOK_SECRET|LUXOR_API_KEY|LUXORAI_API_KEY|FIRECRAWL_API_KEY)[ \t]*=[ \t]*["']?[A-Za-z0-9_-]{12,}/,
];

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".agents",
  ".opencode",
  ".convex",
  "coverage",
  "dist",
  "__pycache__",
  ".venv",
]);

function collectFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const relative = path.relative(root, fullPath);
    if (SKIP_DIRS.has(entry)) continue;
    if (entry.startsWith(".env") && entry !== ".env.example") continue;
    if (entry === "package-lock.json" || entry === "next-env.d.ts") continue;
    if (entry === "opencode.jsonc") continue;
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      collectFiles(fullPath, files);
    } else if (stats.isFile()) {
      files.push(relative);
    }
  }
  return files;
}

describe("Phase 1 — secrets and build safety (T12)", () => {
  it("lists every required environment variable in .env.example without secret values", () => {
    const contents = readFileSync(path.join(root, ".env.example"), "utf8");
    const entries = new Map<string, string>();

    for (const line of contents.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      expect(separator).toBeGreaterThan(0);
      entries.set(trimmed.slice(0, separator), trimmed.slice(separator + 1));
    }

    for (const key of REQUIRED_ENV_KEYS) {
      expect(entries.has(key), `missing ${key} in .env.example`).toBe(true);
    }

    const allowedDefaults: Record<string, string> = {
      NEBIUS_BASE_URL: "https://api.tokenfactory.nebius.com/v1/",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    };

    for (const [key, value] of entries) {
      if (allowedDefaults[key] !== undefined) {
        expect(value).toBe(allowedDefaults[key]);
      } else {
        expect(value, `${key} must not contain a committed value`).toBe("");
      }
    }
  });

  it("contains no literal API keys or secret values in source and config files", () => {
    const files = collectFiles(root);
    const findings: string[] = [];

    for (const relative of files) {
      if (!/\.(ts|tsx|js|jsx|mjs|cjs|json|jsonc|md|py|toml|yaml|yml|txt)$/.test(relative)) {
        continue;
      }
      const contents = readFileSync(path.join(root, relative), "utf8");
      for (const pattern of SECRET_PATTERNS) {
        if (pattern.test(contents)) {
          findings.push(`${relative} matched ${pattern}`);
        }
      }
    }

    expect(findings).toEqual([]);
  });

  it("keeps local env files git-ignored", () => {
    for (const file of [".env.local", ".env local"]) {
      const result = spawnSync("git", ["check-ignore", "-q", file], {
        cwd: root,
      });
      expect(result.status, `${file} should be ignored by git`).toBe(0);
    }
  });
});
