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

function orderIndex(type: BoardComponentType): number {
  return BOARD_COMPONENT_ORDER.indexOf(type);
}

/**
 * Keep the board layout predictable regardless of model output order:
 * safety -> current question -> tools -> timed step -> verification -> video.
 * Duplicate component types are dropped (the first one in the root wins).
 */
export function canonicalizeBoardMarkup(raw: string): string {
  const markup = raw.trim();
  const rootMatch = markup.match(ROOT_PATTERN);
  if (!rootMatch) return markup;

  const lines = markup.split(/\r?\n/);
  const statements = new Map<
    string,
    { name: string; type: BoardComponentType; statement: string }
  >();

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

  const childNames = rootMatch[1]
    .split(",")
    .map((child) => child.trim())
    .filter(Boolean);

  const seenTypes = new Set<BoardComponentType>();
  const chosen: Array<{
    name: string;
    type: BoardComponentType;
    statement: string;
  }> = [];

  for (const name of childNames) {
    const statement = statements.get(name);
    if (!statement || seenTypes.has(statement.type)) continue;
    seenTypes.add(statement.type);
    chosen.push(statement);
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

export function extractVideoGuide(markup: string): VideoGuideRef | null {
  const match = markup.match(
    /VideoGuide\s*\(\s*("(?:[^"\\]|\\.)*")\s*,\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*("(?:[^"\\]|\\.)*"))?\s*\)/,
  );
  if (!match) return null;
  try {
    const title = JSON.parse(match[1]) as string;
    const url = JSON.parse(match[2]) as string;
    const note = match[3] ? (JSON.parse(match[3]) as string) : "";
    if (!url.trim()) return null;
    return {
      title: title.trim() || "Video guide",
      url: url.trim(),
      ...(note.trim() ? { note: note.trim() } : {}),
    };
  } catch {
    return null;
  }
}
