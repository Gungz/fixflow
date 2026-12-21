import { createLibrary } from "@openuidev/react-lang";
import { Board } from "./Board";
import { DiagnosticBranch } from "./DiagnosticBranch";
import { SafetyBanner } from "./SafetyBanner";
import { StepTimer } from "./StepTimer";
import { ToolsChecklist } from "./ToolsChecklist";
import { VerifyReceipt } from "./VerifyReceipt";

export const FIXFLOW_COMPONENT_NAMES = [
  "SafetyBanner",
  "DiagnosticBranch",
  "ToolsChecklist",
  "StepTimer",
  "VerifyReceipt",
] as const;

export const fixflowLibrary = createLibrary({
  id: "fixflow",
  root: "Board",
  components: [
    Board,
    SafetyBanner,
    DiagnosticBranch,
    ToolsChecklist,
    StepTimer,
    VerifyReceipt,
  ],
  componentGroups: [
    {
      name: "FixFlow diagnostic board",
      components: [...FIXFLOW_COMPONENT_NAMES],
      notes: [
        "Always wrap the board in root = Board([...]) and emit SafetyBanner first.",
        "Ask at most one DiagnosticBranch question per turn.",
      ],
    },
  ],
});
