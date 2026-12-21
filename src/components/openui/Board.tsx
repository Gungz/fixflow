"use client";

import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useBoardActions } from "./context";
import { DiagnosticBranch } from "./DiagnosticBranch";
import { SafetyBanner } from "./SafetyBanner";
import { StepTimer } from "./StepTimer";
import { ToolsChecklist } from "./ToolsChecklist";
import { VerifyReceipt } from "./VerifyReceipt";
import { VideoGuide } from "./VideoGuide";
import { VideoPendingCard } from "./VideoPending";

export const Board = defineComponent({
  name: "Board",
  description:
    "Root container for a FixFlow diagnostic board. Order children from safety banner to steps.",
  props: z.object({
    children: z.array(
      z.union([
        SafetyBanner.ref,
        DiagnosticBranch.ref,
        ToolsChecklist.ref,
        StepTimer.ref,
        VerifyReceipt.ref,
        VideoGuide.ref,
      ]),
    ),
  }),
  component: function BoardComponent({ props, renderNode }) {
    const actions = useBoardActions();
    return (
      <div className="fixflow-board">
        {renderNode(props.children)}
        {actions?.videoStatus === "pending" ? <VideoPendingCard /> : null}
      </div>
    );
  },
});
