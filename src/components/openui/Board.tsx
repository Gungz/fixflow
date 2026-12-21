"use client";

import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { DiagnosticBranch } from "./DiagnosticBranch";
import { SafetyBanner } from "./SafetyBanner";
import { StepTimer } from "./StepTimer";
import { ToolsChecklist } from "./ToolsChecklist";
import { VerifyReceipt } from "./VerifyReceipt";
import { VideoGuide } from "./VideoGuide";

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
  component: ({ props, renderNode }) => (
    <div className="fixflow-board">{renderNode(props.children)}</div>
  ),
});
