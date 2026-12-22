"use client";

import type { OpenUIError } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { useEffect, useRef, useState } from "react";
import { canonicalizeBoardMarkup, extractBranch } from "@/lib/board";
import type { BoardProvenance } from "@/lib/sources";
import {
  BoardActionsProvider,
  type BranchSelection,
  type FreeformReply,
  type VideoStatus,
} from "./context";
import { fixflowLibrary } from "./registry";

export type RepairBoardProps = {
  markup: string;
  checkedTools: string[];
  onToggleTool?: (tool: string) => void;
  onBranch?: (selection: BranchSelection) => void | Promise<void>;
  onReply?: (reply: FreeformReply) => void | Promise<void>;
  onSolved?: () => void | Promise<void>;
  provenance?: BoardProvenance;
  isStreaming?: boolean;
  isGenerating?: boolean;
  videoStatus?: VideoStatus;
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
  onReply,
  onSolved,
  provenance,
  isStreaming = false,
  isGenerating = false,
  videoStatus = "none",
}: RepairBoardProps) {
  const previousQuestionRef = useRef<string | null>(null);
  const shouldFocusQuestionRef = useRef(false);

  const canonicalMarkup = markup.trim() ? canonicalizeBoardMarkup(markup) : "";
  const currentQuestion = extractBranch(canonicalMarkup)?.question ?? null;

  useEffect(() => {
    const previousQuestion = previousQuestionRef.current;
    previousQuestionRef.current = currentQuestion;

    if (
      !shouldFocusQuestionRef.current ||
      currentQuestion === null ||
      currentQuestion === previousQuestion
    ) {
      return;
    }
    shouldFocusQuestionRef.current = false;
    const heading = document.querySelector<HTMLElement>(
      "[data-ff-question-heading]",
    );
    heading?.focus();
  }, [canonicalMarkup, currentQuestion]);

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

  async function handleBranch(selection: BranchSelection) {
    if (!onBranch) return;
    shouldFocusQuestionRef.current = true;
    try {
      await onBranch(selection);
    } catch (error) {
      shouldFocusQuestionRef.current = false;
      throw error;
    }
  }

  async function handleReply(reply: FreeformReply) {
    if (!onReply) return;
    shouldFocusQuestionRef.current = true;
    try {
      await onReply(reply);
    } catch (error) {
      shouldFocusQuestionRef.current = false;
      throw error;
    }
  }

  return (
    <BoardActionsProvider
      value={{
        checkedTools,
        onToggleTool,
        onBranch: onBranch ? handleBranch : undefined,
        onReply: onReply ? handleReply : undefined,
        onSolved,
        provenance,
        isGenerating,
        videoStatus,
      }}
    >
      <BoardRenderer markup={canonicalMarkup} isStreaming={isStreaming} />
    </BoardActionsProvider>
  );
}
