"use client";

import { defineComponent } from "@openuidev/react-lang";
import { useState } from "react";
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
  onBranch?: (selection: BranchSelection) => void | Promise<void>;
}) {
  const actions = useBoardActions();
  const branch = onBranch ?? actions?.onBranch;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = submitting || Boolean(actions?.isGenerating);

  async function handleAnswer(answer: string) {
    if (busy || !branch) return;
    setError(null);
    setSubmitting(true);
    try {
      await branch({ question, answer });
    } catch {
      setError("Couldn't update the board. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="ff-branch"
      aria-label="Diagnostic question"
      aria-busy={busy}
    >
      <h2>{question}</h2>
      <div className="ff-branch-buttons">
        <button
          type="button"
          style={{ minHeight: 48 }}
          disabled={busy}
          onClick={() => {
            void handleAnswer(yesLabel);
          }}
        >
          {yesLabel}
        </button>
        <button
          type="button"
          style={{ minHeight: 48 }}
          disabled={busy}
          onClick={() => {
            void handleAnswer(noLabel);
          }}
        >
          {noLabel}
        </button>
      </div>
      {busy ? (
        <p className="ff-branch-working" role="status" aria-live="polite">
          <span className="ff-spinner" aria-hidden="true" />
          Updating repair board…
        </p>
      ) : null}
      {error ? (
        <p className="ff-error ff-branch-error" role="alert">
          {error}
        </p>
      ) : null}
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
