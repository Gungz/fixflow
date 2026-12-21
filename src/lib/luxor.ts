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

export type VerificationRequest = {
  label: string;
  code: string;
};

const ERROR_CODE_PATTERN = /\b([A-Z]{1,2}\d{1,2})\b/;
const VOLTAGE_PATTERN = /(\d+(?:\.\d+)?)\s*(?:v|volts?)\b/i;
const CURRENT_PATTERN = /(\d+(?:\.\d+)?)\s*(?:a|amps?)\b/i;

const ERROR_CODE_MEANINGS: Record<string, string> = {
  E4: "outdoor unit fault",
  F3: "discharge temperature fault",
  H6: "position detection fault",
  U4: "communication fault",
};

export function needsSandboxVerification(text: string): boolean {
  return buildVerificationRequest(text) !== null;
}

export function buildVerificationRequest(
  text: string,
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
      };
    }
  }

  const errorCode = text.match(ERROR_CODE_PATTERN);
  if (errorCode) {
    const code = errorCode[1];
    const meaning = ERROR_CODE_MEANINGS[code] ?? "consult service manual";
    return {
      label: `Error code ${code}`,
      code: `print(${JSON.stringify(`${code}: ${meaning}`)})`,
    };
  }

  return null;
}
