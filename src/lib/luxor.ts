export type LuxorVerificationReceipt = {
  label: string;
  value: string;
  sandboxId: string;
  exitCode: number;
  stdout: string;
  stderr: string;
};

export type LuxorVerifyInput = {
  label: string;
  code: string;
};

export type LuxorVerifierOptions = {
  workerUrl: string;
  fetchImpl?: typeof fetch;
};

type WorkerResponse = {
  label?: string;
  sandbox_id?: string;
  exit_code?: number;
  stdout?: string;
  stderr?: string;
};

export function createLuxorVerifier({
  workerUrl,
  fetchImpl = fetch,
}: LuxorVerifierOptions) {
  return async function verify(
    input: LuxorVerifyInput,
  ): Promise<LuxorVerificationReceipt> {
    if (!workerUrl) {
      throw new Error("LUXOR_WORKER_URL is not configured");
    }

    const endpoint = `${workerUrl.replace(/\/+$/, "")}/verify`;
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: input.label, code: input.code }),
    });

    if (!response.ok) {
      throw new Error(`Luxor worker failed (${response.status})`);
    }

    const payload = (await response.json()) as WorkerResponse;
    const exitCode = payload.exit_code ?? 1;
    const stdout = (payload.stdout ?? "").trim();
    const stderr = (payload.stderr ?? "").trim();
    const sandboxId = payload.sandbox_id ?? "";

    if (exitCode !== 0) {
      throw new Error(
        `Luxor verification failed (exit ${exitCode})${stderr ? `: ${stderr}` : ""}`,
      );
    }
    if (!sandboxId) {
      throw new Error("Luxor worker returned no sandbox_id");
    }
    if (!stdout) {
      throw new Error("Luxor verification produced no output");
    }

    return {
      label: payload.label || input.label,
      value: stdout,
      sandboxId,
      exitCode,
      stdout,
      stderr,
    };
  };
}

export type VerificationBasis = "calculation" | "manual" | "ai" | "transcript";

export type VerificationManual = {
  url: string;
  title?: string;
  markdown: string;
};

export type VerificationRequest = {
  label: string;
  code: string;
  basis?: VerificationBasis;
};

export type VerificationBuildContext = {
  manual?: VerificationManual | null;
};

const ERROR_CODE_PATTERN = /\b([A-Z]{1,2}\d{1,2})\b/;
const VOLTAGE_PATTERN = /(\d+(?:\.\d+)?)\s*(?:v|volts?)\b/i;
const CURRENT_PATTERN = /(\d+(?:\.\d+)?)\s*(?:a|amps?)\b/i;
const MAX_VERIFICATION_CODE_LENGTH = 4000;
const MAX_VERIFICATION_LABEL_LENGTH = 200;
const MAX_MANUAL_EXCERPT_CHARS = 1400;
const MAX_MATCHED_LINE_CHARS = 240;

const UNSAFE_SCRIPT_PATTERN =
  /\b(?:import\s+(?:os|sys|subprocess|socket|shutil|pathlib|requests|urllib|http|ftplib|ctypes|multiprocessing|threading|signal|pty|tempfile)|from\s+(?:os|sys|subprocess|socket|shutil|pathlib|requests|urllib|http|ftplib|ctypes|multiprocessing|threading|signal|pty|tempfile)\b|__import__|eval\s*\(|exec\s*\(|compile\s*\(|open\s*\(|os\.|subprocess\.|socket\.)/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsCodeWord(text: string, code: string): boolean {
  return new RegExp(`\\b${escapeRegExp(code)}\\b`, "i").test(text);
}

function buildManualExcerpt(
  markdown: string,
  code: string,
): { excerpt: string; matchedLine: string } | null {
  const lines = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const codeLine = lines.find((line) => containsCodeWord(line, code));
  if (!codeLine) return null;

  return {
    excerpt: codeLine.slice(0, MAX_MANUAL_EXCERPT_CHARS),
    matchedLine: codeLine.slice(0, MAX_MATCHED_LINE_CHARS),
  };
}

function buildManualVerifiedScript(input: {
  code: string;
  manual: VerificationManual;
  excerpt: string;
}): string {
  return [
    "manual = " + JSON.stringify(input.excerpt),
    "code = " + JSON.stringify(input.code),
    "source_url = " + JSON.stringify(input.manual.url),
    "haystack = manual.lower()",
    "assert code.lower() in haystack, 'manual does not mention the error code'",
    "matched = next((line.strip() for line in manual.splitlines() if code.lower() in line.lower()), manual.strip())",
    "matched = matched[:240]",
    "print(f'{matched} (source: {source_url})')",
  ].join("\n");
}

export function needsSandboxVerification(
  text: string,
  context: VerificationBuildContext = {},
): boolean {
  return buildVerificationRequest(text, context) !== null;
}

export function buildVerificationRequest(
  text: string,
  context: VerificationBuildContext = {},
): VerificationRequest | null {
  const voltage = text.match(VOLTAGE_PATTERN);
  const current = text.match(CURRENT_PATTERN);
  if (voltage && current) {
    const volts = Number(voltage[1]);
    const amps = Number(current[1]);
    if (Number.isFinite(volts) && Number.isFinite(amps)) {
      return {
        label: "Max load",
        code: `print(round(${volts} * ${amps}, 2))`,
        basis: "calculation",
      };
    }
  }

  const errorCode = text.match(ERROR_CODE_PATTERN);
  if (!errorCode) return null;

  const code = errorCode[1].toUpperCase();
  const manual = context.manual;
  if (!manual) return null;

  const manualExcerpt = buildManualExcerpt(manual.markdown, code);
  if (!manualExcerpt) return null;

  return {
    label: `Error code ${code}`,
    code: buildManualVerifiedScript({
      code,
      manual,
      excerpt: manualExcerpt.excerpt,
    }),
    basis: "manual",
  };
}

export function validateVerificationRequest(
  input: unknown,
): VerificationRequest | null {
  if (!input || typeof input !== "object") return null;
  const record = input as Record<string, unknown>;
  const label = typeof record.label === "string" ? record.label.trim() : "";
  const code = typeof record.code === "string" ? record.code.trim() : "";

  if (!label || label.length > MAX_VERIFICATION_LABEL_LENGTH) return null;
  if (!code || code.length > MAX_VERIFICATION_CODE_LENGTH) return null;
  if (!/\bprint\s*\(/.test(code)) return null;
  if (UNSAFE_SCRIPT_PATTERN.test(code)) return null;

  return { label, code };
}
