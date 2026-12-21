"use client";

import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useBoardActions, type BranchSelection } from "./context";
import { SourceFooter } from "./SourceFooter";

export function DiagnosticBranchView({
  question,
  yesLabel = "Yes",
  noLabel = "No",
  onBranch,
}: {
  question: string;
  yesLabel?: string;
  noLabel?: string;
  onBranch?: (selection: BranchSelection) => void;
}) {
  const actions = useBoardActions();
  const branch = onBranch ?? actions?.onBranch;

  return (
    <section className="ff-branch" aria-label="Diagnostic question">
      <h3>{question}</h3>
      <div className="ff-branch-buttons">
        <button
          type="button"
          style={{ minHeight: 48 }}
          onClick={() => branch?.({ question, answer: yesLabel })}
        >
          {yesLabel}
        </button>
        <button
          type="button"
          style={{ minHeight: 48 }}
          onClick={() => branch?.({ question, answer: noLabel })}
        >
          {noLabel}
        </button>
      </div>
      <SourceFooter role="step" provenance={actions?.provenance} />
    </section>
  );
}

export const DiagnosticBranch = defineComponent({
  name: "DiagnosticBranch",
  description:
    "One yes/no question with two thumb-friendly buttons. Ask at most one DiagnosticBranch per turn.",
  props: z.object({
    question: z.string(),
    yesLabel: z.string().optional(),
    noLabel: z.string().optional(),
  }),
  component: ({ props }) => (
    <DiagnosticBranchView
      question={props.question}
      yesLabel={props.yesLabel}
      noLabel={props.noLabel}
    />
  ),
});
