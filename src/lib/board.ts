import type { VideoGuideRef } from "./videos";

export const BOARD_COMPONENT_ORDER = [
  "SafetyBanner",
  "DiagnosticBranch",
  "ToolsChecklist",
  "StepTimer",
  "VerifyReceipt",
  "VideoGuide",
] as const;

export type BoardComponentType = (typeof BOARD_COMPONENT_ORDER)[number];

const COMPONENT_STATEMENT_PATTERN =
  /^([A-Za-z_]\w*)\s*=\s*(SafetyBanner|DiagnosticBranch|ToolsChecklist|StepTimer|VerifyReceipt|VideoGuide)\s*\(([^\n]*)\)\s*;?\s*$/;
const ROOT_PATTERN = /^root\s*=\s*Board\s*\(\[([\s\S]*?)\]\)\s*;?\s*$/m;

type BoardStatement = {
  name: string;
  type: BoardComponentType;
  statement: string;
};

function orderIndex(type: BoardComponentType): number {
  return BOARD_COMPONENT_ORDER.indexOf(type);
}

/**
 * Models occasionally omit the `root = Board([...])` statement and emit only
 * component assignments. Synthesize a canonical root so valid components still
 * render instead of falling back to a generic board.
 */
export function normalizeBoardText(raw: string): string {
  let text = raw.trim();
  const fence = text.match(/```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)```/);
  if (fence) {
    text = fence[1].trim();
  }
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line === "" ||
        /^root\s*=\s*Board\s*\(/.test(line) ||
        COMPONENT_STATEMENT_PATTERN.test(line),
    );
  return canonicalizeBoardMarkup(ensureRootBoard(lines.join("\n").trim()));
}

export function isLikelyValidBoard(markup: string): boolean {
  const text = normalizeBoardText(markup);
  if (!/^root\s*=\s*Board\s*\(/.test(text)) return false;
  if (!/\bSafetyBanner\s*\(/.test(text)) return false;
  return true;
}

export function ensureRootBoard(raw: string): string {
  const markup = raw.trim();
  if (!markup || ROOT_PATTERN.test(markup)) return markup;

  const statements: Array<{
    name: string;
    type: BoardComponentType;
  }> = [];
  for (const line of markup.split(/\r?\n/)) {
    const match = line.trim().match(COMPONENT_STATEMENT_PATTERN);
    if (!match) continue;
    statements.push({
      name: match[1],
      type: match[2] as BoardComponentType,
    });
  }
  if (statements.length === 0) return markup;

  const ordered = [...statements].sort(
    (a, b) => orderIndex(a.type) - orderIndex(b.type),
  );
  return [
    `root = Board([${ordered.map((statement) => statement.name).join(", ")}])`,
    markup,
  ].join("\n");
}

function resolveRootChild(
  child: string,
  statements: Map<string, BoardStatement>,
  allStatements: BoardStatement[],
): BoardStatement | undefined {
  const exact = statements.get(child);
  if (exact) return exact;

  const lower = child.toLowerCase();
  const byName = allStatements.find(
    (statement) => statement.name.toLowerCase() === lower,
  );
  if (byName) return byName;

  return allStatements.find(
    (statement) => statement.type.toLowerCase() === lower,
  );
}

/**
 * Keep the board layout predictable regardless of model output order:
 * safety -> current question -> tools -> timed step -> verification -> video.
 * Duplicate component types are dropped (the first one in the root wins),
 * except VideoGuide, which allows up to two verified step videos.
 *
 * Root children are resolved by variable name first, then case-insensitive
 * name, then component type (e.g. `SafetyBanner` -> `safety = SafetyBanner(...)`).
 * If any root reference is still unresolved, rebuild from all valid statements
 * so appending videos can never drop the rest of the board.
 */
export function canonicalizeBoardMarkup(raw: string): string {
  const markup = raw.trim();
  const rootMatch = markup.match(ROOT_PATTERN);
  if (!rootMatch) return markup;

  const lines = markup.split(/\r?\n/);
  const statements = new Map<string, BoardStatement>();

  for (const line of lines) {
    const trimmed = line.trim();
    const match = trimmed.match(COMPONENT_STATEMENT_PATTERN);
    if (!match) continue;
    statements.set(match[1], {
      name: match[1],
      type: match[2] as BoardComponentType,
      statement: trimmed,
    });
  }

  const allStatements = Array.from(statements.values());
  const childNames = rootMatch[1]
    .split(",")
    .map((child) => child.trim())
    .filter(Boolean);

  const seenNames = new Set<string>();
  const seenTypes = new Set<BoardComponentType>();
  const chosen: BoardStatement[] = [];

  const add = (statement: BoardStatement) => {
    if (seenNames.has(statement.name)) return;
    if (statement.type === "VideoGuide") {
      const videoCount = chosen.filter(
        (component) => component.type === "VideoGuide",
      ).length;
      if (videoCount >= 2) return;
    } else if (seenTypes.has(statement.type)) {
      return;
    }
    seenNames.add(statement.name);
    seenTypes.add(statement.type);
    chosen.push(statement);
  };

  let hadUnresolvedChild = false;
  for (const name of childNames) {
    const statement = resolveRootChild(name, statements, allStatements);
    if (!statement) {
      hadUnresolvedChild = true;
      continue;
    }
    add(statement);
  }

  if (hadUnresolvedChild || chosen.length === 0) {
    chosen.length = 0;
    seenNames.clear();
    seenTypes.clear();
    const ordered = [...allStatements].sort(
      (a, b) => orderIndex(a.type) - orderIndex(b.type),
    );
    for (const statement of ordered) add(statement);
  }

  if (chosen.length === 0) return markup;

  chosen.sort((a, b) => orderIndex(a.type) - orderIndex(b.type));

  const extraLines = lines
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (ROOT_PATTERN.test(line)) return false;
      return !COMPONENT_STATEMENT_PATTERN.test(line);
    });

  return [
    `root = Board([${chosen.map((component) => component.name).join(", ")}])`,
    ...chosen.map((component) => component.statement),
    ...extraLines,
  ].join("\n");
}

export function extractBranch(markup: string): {
  question: string;
  yesLabel: string;
  noLabel: string;
  instruction: string;
} | null {
  const match = markup.match(
    /DiagnosticBranch\s*\(\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*("(?:[^"\\]|\\.)*"))?(?:\s*,\s*("(?:[^"\\]|\\.)*"))?(?:\s*,\s*("(?:[^"\\]|\\.)*"))?/,
  );
  if (!match) return null;
  try {
    const question = JSON.parse(match[1]) as string;
    const yesLabel = match[2] ? (JSON.parse(match[2]) as string) : "Yes";
    const noLabel = match[3] ? (JSON.parse(match[3]) as string) : "No";
    const instruction = match[4] ? (JSON.parse(match[4]) as string) : "";
    return { question, yesLabel, noLabel, instruction };
  } catch {
    return null;
  }
}

export function extractBranchQuestion(markup: string): string | null {
  return extractBranch(markup)?.question ?? null;
}

const VIDEO_STATEMENT_PATTERN =
  /^([A-Za-z_]\w*)\s*=\s*VideoGuide\s*\(([^\n]*)\)\s*;?\s*$/gm;

/**
 * Remove every VideoGuide statement and its root reference. Used when a step
 * has no verified video so a previous or model-invented video can never leak
 * into the next question.
 */
export function stripVideoGuides(markup: string): string {
  const removed: string[] = [];
  let result = markup.replace(
    VIDEO_STATEMENT_PATTERN,
    (_full, name: string) => {
      removed.push(name);
      return "";
    },
  );
  if (removed.length === 0) return markup;

  const rootMatch = result.match(ROOT_PATTERN);
  if (rootMatch) {
    const removedLower = new Set(removed.map((name) => name.toLowerCase()));
    const children = rootMatch[1]
      .split(",")
      .map((child) => child.trim())
      .filter(
        (child) =>
          child.length > 0 &&
          child.toLowerCase() !== "videoguide" &&
          !removedLower.has(child.toLowerCase()),
      )
      .join(", ");
    result = result.replace(rootMatch[0], `root = Board([${children}])`);
  }

  return result.replace(/\n{3,}/g, "\n\n").trim();
}

export function extractVideoGuides(markup: string): VideoGuideRef[] {
  const results: VideoGuideRef[] = [];
  const seen = new Set<string>();
  const pattern =
    /VideoGuide\s*\(\s*("(?:[^"\\]|\\.)*")\s*,\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*("(?:[^"\\]|\\.)*"))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(markup)) !== null) {
    try {
      const title = JSON.parse(match[1]) as string;
      const url = JSON.parse(match[2]) as string;
      const note = match[3] ? (JSON.parse(match[3]) as string) : "";
      const trimmedUrl = url.trim();
      if (!trimmedUrl || seen.has(trimmedUrl)) continue;
      seen.add(trimmedUrl);
      results.push({
        title: title.trim() || "Video guide",
        url: trimmedUrl,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
    } catch {
      // Ignore malformed video statements and keep scanning the board.
    }
  }
  return results;
}

export function extractVideoGuide(markup: string): VideoGuideRef | null {
  return extractVideoGuides(markup)[0] ?? null;
}
