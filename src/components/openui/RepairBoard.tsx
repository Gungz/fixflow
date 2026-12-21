"use client";

import type { OpenUIError } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { useEffect, useRef, useState } from "react";
import { canonicalizeBoardMarkup } from "@/lib/board";
import type { BoardProvenance } from "@/lib/sources";
import {
  BoardActionsProvider,
  type BranchSelection,
} from "./context";
import { fixflowLibrary } from "./registry";

export type RepairBoardProps = {
  markup: string;
  checkedTools: string[];
  onToggleTool?: (tool: string) => void;
  onBranch?: (selection: BranchSelection) => void | Promise<void>;
  provenance?: BoardProvenance;
  isStreaming?: boolean;
  isGenerating?: boolean;
};

function BoardRenderer({
  markup,
  isStreaming,
}: {
  markup: string;
  isStreaming: boolean;
}) {
  const [errors, setErrors] = useState<OpenUIError[]>([]);
  const previousMarkup = useRef(markup);
  const hasFatalError = errors.some((error) => error.severity !== "warning");
  const showFallback = !isStreaming && hasFatalError;

  useEffect(() => {
    if (previousMarkup.current !== markup) {
      previousMarkup.current = markup;
      setErrors([]);
    }
  }, [markup]);

  if (showFallback) {
    return (
      <div
        className="ff-board-fallback"
        role="alert"
        data-testid="board-fallback"
      >
        Couldn&apos;t display this board. Tap a branch button or send another
        message to try again.
      </div>
    );
  }

  return (
    <Renderer
      response={markup}
      library={fixflowLibrary}
      isStreaming={isStreaming}
      onError={setErrors}
    />
  );
}

export function RepairBoard({
  markup,
  checkedTools,
  onToggleTool,
  onBranch,
  provenance,
  isStreaming = false,
  isGenerating = false,
}: RepairBoardProps) {
  if (!markup.trim()) {
    return (
      <div
        className="ff-board-waiting"
        data-testid="board-waiting"
        role="status"
        aria-live="polite"
      >
        Waiting for diagnosis…
      </div>
    );
  }

  const canonicalMarkup = canonicalizeBoardMarkup(markup);

  return (
    <BoardActionsProvider
      value={{
        checkedTools,
        onToggleTool,
        onBranch,
        provenance,
        isGenerating,
      }}
    >
      <BoardRenderer markup={canonicalMarkup} isStreaming={isStreaming} />
    </BoardActionsProvider>
  );
}
