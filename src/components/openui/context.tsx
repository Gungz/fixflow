"use client";

import type { BoardProvenance } from "@/lib/sources";
import { createContext, useContext } from "react";

export type BranchSelection = {
  question: string;
  answer: string;
};

export type BoardActions = {
  checkedTools: string[];
  onToggleTool?: (tool: string) => void;
  onBranch?: (selection: BranchSelection) => void | Promise<void>;
  provenance?: BoardProvenance;
  isGenerating?: boolean;
};

const BoardActionsContext = createContext<BoardActions | null>(null);

export const BoardActionsProvider = BoardActionsContext.Provider;

export function useBoardActions(): BoardActions | null {
  return useContext(BoardActionsContext);
}
