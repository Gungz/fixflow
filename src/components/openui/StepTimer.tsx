"use client";

import { defineComponent } from "@openuidev/react-lang";
import { useEffect, useState } from "react";
import { z } from "zod";
import { useBoardActions } from "./context";
import { SourceFooter } from "./SourceFooter";

export function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60)
    .toString()
    .padStart(2, "0");
  const remainder = (safe % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

type TimerState = {
  total: number;
  remaining: number;
  running: boolean;
  announcement: string;
};

export function StepTimerView({
  title,
  durationSeconds,
  instruction,
}: {
  title: string;
  durationSeconds: number;
  instruction?: string;
}) {
  const actions = useBoardActions();
  const total = Math.max(0, Math.floor(durationSeconds));
  const [state, setState] = useState<TimerState>({
    total,
    remaining: total,
    running: false,
    announcement: "",
  });

  const remaining = state.total === total ? state.remaining : total;
  const running = state.total === total ? state.running : false;
  const announcement = state.total === total ? state.announcement : "";

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setState((previous) => {
        if (previous.total !== total) return previous;
        const nextRemaining = Math.max(0, previous.remaining - 1);
        return {
          total,
          remaining: nextRemaining,
          running: nextRemaining > 0,
          announcement:
            nextRemaining === 0 ? "Timer finished." : previous.announcement,
        };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, total]);

  return (
    <section className="ff-timer" aria-label={title}>
      <h2>{title}</h2>
      {instruction ? <p>{instruction}</p> : null}
      <output className="ff-timer-clock" role="timer">
        {formatTimer(remaining)}
      </output>
      <span className="ff-sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      <div className="ff-timer-controls">
        <button
          type="button"
          disabled={running || remaining === 0}
          onClick={() =>
            setState({
              total,
              remaining,
              running: true,
              announcement: "Timer started.",
            })
          }
        >
          Start
        </button>
        <button
          type="button"
          disabled={!running}
          onClick={() =>
            setState({
              total,
              remaining,
              running: false,
              announcement: "Timer paused.",
            })
          }
        >
          Pause
        </button>
        <button
          type="button"
          onClick={() =>
            setState({
              total,
              remaining: total,
              running: false,
              announcement: "Timer reset.",
            })
          }
        >
          Reset
        </button>
      </div>
      <SourceFooter role="step" provenance={actions?.provenance} />
    </section>
  );
}

export const StepTimer = defineComponent({
  name: "StepTimer",
  description:
    "Inline countdown timer for timed repair steps such as power-cycling or waiting for pressure to settle.",
  props: z.object({
    title: z.string(),
    durationSeconds: z.number(),
    instruction: z.string().optional(),
  }),
  component: ({ props }) => (
    <StepTimerView
      title={props.title}
      durationSeconds={props.durationSeconds}
      instruction={props.instruction}
    />
  ),
});
