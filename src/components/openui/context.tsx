"use client";

import type { BoardProvenance } from "@/lib/sources";
import { createContext, useContext } from "react";

export type BranchSelection = {
  question: string;
  answer: string;
};

export type FreeformReply = {
  question: string;
  text: string;
};

export type VideoStatus = "pending" | "ready" | "none";

export type BoardActions = {
  checkedTools: string[];
  onToggleTool?: (tool: string) => void;
  onBranch?: (selection: BranchSelection) => void | Promise<void>;
  onReply?: (reply: FreeformReply) => void | Promise<void>;
  onSolved?: () => void | Promise<void>;
  provenance?: BoardProvenance;
  isGenerating?: boolean;
  videoStatus?: VideoStatus;
};

const BoardActionsContext = createContext<BoardActions | null>(null);

export const BoardActionsProvider = BoardActionsContext.Provider;

export function useBoardActions(): BoardActions | null {
  return useContext(BoardActionsContext);
}
