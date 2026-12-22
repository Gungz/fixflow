"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

export const SOLVED_FEEDBACK_OPTIONS = [
  "How to Check",
  "Video",
  "Verification",
  "Other",
] as const;

export type SolvedFeedback = {
  helpful: string[];
  text: string;
};

export type SolvedCardProps = {
  onSendFeedback: (feedback: SolvedFeedback) => void | Promise<void>;
  onSkip?: () => void | Promise<void>;
  onReopen: () => void | Promise<void>;
  feedbackSubmittedAt?: number | null;
  feedbackSkippedAt?: number | null;
  initialHelpful?: string[];
  initialText?: string;
  newDiagnosisHref?: string;
};

export function SolvedCard({
  onSendFeedback,
  onSkip,
  onReopen,
  feedbackSubmittedAt = null,
  feedbackSkippedAt = null,
  initialHelpful = [],
  initialText = "",
  newDiagnosisHref = "/",
}: SolvedCardProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const textId = useId();
  const [helpful, setHelpful] = useState<string[]>(initialHelpful);
  const [text, setText] = useState(initialText);
  const [submittedLocally, setSubmittedLocally] = useState(false);
  const [skippedLocally, setSkippedLocally] = useState(false);
  const [busyAction, setBusyAction] = useState<
    "feedback" | "skip" | "reopen" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const busy = busyAction !== null;
  const submitted = Boolean(feedbackSubmittedAt) || submittedLocally;
  const skipped = !submitted && (Boolean(feedbackSkippedAt) || skippedLocally);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  function toggleHelpful(option: string) {
    setHelpful((previous) =>
      previous.includes(option)
        ? previous.filter((item) => item !== option)
        : [...previous, option],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setBusyAction("feedback");
    try {
      await onSendFeedback({ helpful, text: text.trim() });
      setSubmittedLocally(true);
      setSkippedLocally(false);
    } catch {
      setError("Couldn't save feedback. Try again.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSkip() {
    if (busy || !onSkip) return;
    setError(null);
    setBusyAction("skip");
    try {
      await onSkip();
      setSkippedLocally(true);
    } catch {
      setError("Couldn't skip feedback. Try again.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReopen() {
    if (busy) return;
    setError(null);
    setBusyAction("reopen");
    try {
      await onReopen();
    } catch {
      setError("Couldn't reopen the diagnosis. Try again.");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section
      className="ff-solved"
      aria-labelledby={headingId}
      aria-busy={busy}
    >
      <p className="ff-solved-kicker">
        <span className="ff-solved-check" aria-hidden="true">
          ✓
        </span>
        Issue Solved
      </p>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        Issue solved
      </h2>
      <p className="ff-solved-copy">
        You marked this as fixed. FixFlow stopped asking questions.
      </p>

      {submitted ? (
        <p className="ff-solved-status" role="status" aria-live="polite">
          Thanks — feedback saved.
        </p>
      ) : skipped ? (
        <p className="ff-solved-status" role="status" aria-live="polite">
          No feedback sent.
        </p>
      ) : (
        <form className="ff-solved-feedback" onSubmit={handleSubmit}>
          <fieldset>
            <legend>What helped most? (optional)</legend>
            <div className="ff-solved-chips">
              {SOLVED_FEEDBACK_OPTIONS.map((option) => {
                const selected = helpful.includes(option);
                return (
                  <button
                    key={option}
                    type="button"
                    className="ff-solved-chip"
                    style={{ minHeight: 48 }}
                    aria-pressed={selected}
                    disabled={busy}
                    onClick={() => toggleHelpful(option)}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label htmlFor={textId}>Anything confusing or missing?</label>
          <textarea
            id={textId}
            name="feedback"
            rows={3}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Optional feedback"
            maxLength={600}
            disabled={busy}
          />
          <div className="ff-solved-feedback-actions">
            <button type="submit" disabled={busy}>
              Send feedback
            </button>
            {onSkip ? (
              <button type="button" disabled={busy} onClick={() => void handleSkip()}>
                Skip
              </button>
            ) : null}
          </div>
        </form>
      )}

      {busyAction === "reopen" ? (
        <p className="ff-status ff-status-working" role="status">
          <span className="ff-spinner" aria-hidden="true" />
          Reopening diagnosis…
        </p>
      ) : null}
      {error ? (
        <p className="ff-error ff-solved-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="ff-solved-actions">
        <a className="ff-solved-new" href={newDiagnosisHref}>
          Start a new diagnosis
        </a>
        <button
          type="button"
          className="ff-solved-reopen"
          disabled={busy}
          onClick={() => void handleReopen()}
        >
          Not fixed after all? Continue diagnosis
        </button>
      </div>
    </section>
  );
}
