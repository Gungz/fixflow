"use client";

import { defineComponent } from "@openuidev/react-lang";
import { useId, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  useBoardActions,
  type BranchSelection,
  type FreeformReply,
} from "./context";
import { SourceFooter } from "./SourceFooter";

export function DiagnosticBranchView({
  question,
  yesLabel = "Yes",
  noLabel = "No",
  instruction = "",
  onBranch,
  onReply,
  onSolved,
}: {
  question: string;
  yesLabel?: string;
  noLabel?: string;
  instruction?: string;
  onBranch?: (selection: BranchSelection) => void | Promise<void>;
  onReply?: (reply: FreeformReply) => void | Promise<void>;
  onSolved?: () => void | Promise<void>;
}) {
  const actions = useBoardActions();
  const branch = onBranch ?? actions?.onBranch;
  const reply = onReply ?? actions?.onReply;
  const solved = onSolved ?? actions?.onSolved;
  const [submitting, setSubmitting] = useState(false);
  const [solving, setSolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const busy = submitting || solving || Boolean(actions?.isGenerating);
  const headingId = useId();
  const guideId = useId();
  const helperId = useId();
  const replyInputId = useId();
  const replyHelperId = useId();
  const hasInstruction = instruction.trim().length > 0;
  const describedBy = [hasInstruction ? guideId : null, helperId]
    .filter(Boolean)
    .join(" ");
  const showVideoLink =
    actions?.videoStatus === "ready" || actions?.videoStatus === "pending";

  async function handleAnswer(answer: string) {
    if (busy || !branch) return;
    setError(null);
    setSubmitting(true);
    try {
      await branch({ question, answer });
      setReplyText("");
    } catch {
      setError("Couldn't update the board. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReplySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !reply) return;
    const text = replyText.trim();
    if (!text) {
      setError("Tell FixFlow what changed or what you've tried.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await reply({ question, text });
      setReplyText("");
    } catch {
      setError("Couldn't update the board. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSolved() {
    if (busy || !solved) return;
    setError(null);
    setSolving(true);
    try {
      await solved();
    } catch {
      setError("Couldn't mark this as solved. Try again.");
    } finally {
      setSolving(false);
    }
  }

  return (
    <section
      className="ff-branch"
      aria-labelledby={headingId}
      aria-describedby={describedBy}
      aria-busy={busy}
    >
      <p className="ff-branch-kicker">Step Question</p>
      <h2 id={headingId} data-ff-question-heading tabIndex={-1}>
        {question}
      </h2>
      {hasInstruction ? (
        <div className="ff-branch-guide" id={guideId}>
          <h3 className="ff-branch-guide-label">How to Check</h3>
          <p>{instruction.trim()}</p>
        </div>
      ) : null}
      <div className="ff-branch-buttons">
        <button
          type="button"
          style={{ minHeight: 48 }}
          disabled={busy}
          aria-describedby={describedBy}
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
          aria-describedby={describedBy}
          onClick={() => {
            void handleAnswer(noLabel);
          }}
        >
          {noLabel}
        </button>
      </div>
      <p className="ff-branch-helper" id={helperId}>
        Choose the answer that matches what you see.
      </p>
      {reply ? (
        <form
          className="ff-branch-reply"
          onSubmit={handleReplySubmit}
          aria-busy={busy}
        >
          <label htmlFor={replyInputId}>Or Tell FixFlow What You See</label>
          <textarea
            id={replyInputId}
            name="reply"
            rows={2}
            value={replyText}
            onChange={(event) => setReplyText(event.target.value)}
            placeholder="e.g. The fan spins now, but the air is still warm."
            autoComplete="off"
            maxLength={600}
            disabled={busy}
            aria-describedby={replyHelperId}
          />
          <p className="ff-branch-reply-helper" id={replyHelperId}>
            Not sure which button fits? Describe what changed or what
            you&apos;ve tried.
          </p>
          <button type="submit" disabled={busy}>
            Send to FixFlow
          </button>
        </form>
      ) : null}
      {showVideoLink ? (
        <p className="ff-branch-video-link-row">
          <a className="ff-branch-video-link" href="#ff-step-video">
            Watch how to check this <span aria-hidden="true">↓</span>
          </a>
        </p>
      ) : null}
      {busy ? (
        <p className="ff-branch-working" role="status" aria-live="polite">
          <span className="ff-spinner" aria-hidden="true" />
          {solving ? "Marking as solved…" : "Preparing next step…"}
        </p>
      ) : null}
      {error ? (
        <p className="ff-error ff-branch-error" role="alert">
          {error}
        </p>
      ) : null}
      {solved ? (
        <div className="ff-branch-solved-row">
          <span>Issue solved?</span>
          <button
            type="button"
            className="ff-branch-solved-button"
            style={{ minHeight: 48 }}
            disabled={busy}
            onClick={() => {
              void handleSolved();
            }}
          >
            Yes, mark as solved
          </button>
        </div>
      ) : null}
      <SourceFooter role="step" provenance={actions?.provenance} />
    </section>
  );
}

export const DiagnosticBranch = defineComponent({
  name: "DiagnosticBranch",
  description:
    "One yes/no question with a how-to-check instruction and two thumb-friendly outcome buttons. Always include the instruction fourth argument. Ask at most one DiagnosticBranch per turn.",
  props: z.object({
    question: z.string(),
    yesLabel: z.string().optional(),
    noLabel: z.string().optional(),
    instruction: z.string().optional(),
  }),
  component: ({ props }) => (
    <DiagnosticBranchView
      question={props.question}
      yesLabel={props.yesLabel}
      noLabel={props.noLabel}
      instruction={props.instruction}
    />
  ),
});
