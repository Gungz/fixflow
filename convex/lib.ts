export type SafetyLevel = "safe" | "caution" | "call_pro";

const CALL_PRO_PATTERN =
  /\b(gas leak|gas smell|smell(?:s|ing)?\s+(?:like\s+)?gas|mains|high voltage|high-voltage|240\s?v|230\s?v|exposed wires?|live wire|structural|ceiling collapse|burning smell|smoke from|fire)\b/i;

const CAUTION_PATTERN =
  /\b(outlet|breaker|electrical|wiring|water leak|flood|battery|capacitor|roof|ladder|refrigerant)\b/i;

export function inferSafetyLevel(text: string): SafetyLevel {
  if (CALL_PRO_PATTERN.test(text)) return "call_pro";
  if (CAUTION_PATTERN.test(text)) return "caution";
  return "safe";
}

export function slugBase(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return base || "repair";
}

export function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 6) || "0000";
}

export function buildInitialMarkup(
  symptom: string,
  safetyLevel: SafetyLevel,
): string {
  const safeSymptom = symptom.replace(/\s+/g, " ").trim().slice(0, 160);
  const message = JSON.stringify(
    safetyLevel === "call_pro"
      ? "Potential hazard detected. Stop and contact a licensed technician before continuing."
      : `Starting a safe check for: ${safeSymptom}`,
  );

  if (safetyLevel === "call_pro") {
    return `root = Board([safety])
safety = SafetyBanner("call_pro", ${message})`;
  }

  return `root = Board([safety, branch])
safety = SafetyBanner(${JSON.stringify(safetyLevel)}, ${message})
branch = DiagnosticBranch("Did that change the symptom?", "Yes", "No", "Compare how the device behaves now with how it behaved before you started.")`;
}
