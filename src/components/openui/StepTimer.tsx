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
  });

  const remaining = state.total === total ? state.remaining : total;
  const running = state.total === total ? state.running : false;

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
        };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, total]);

  return (
    <section className="ff-timer" aria-label={title}>
      <h3>{title}</h3>
      {instruction ? <p>{instruction}</p> : null}
      <output className="ff-timer-clock" aria-live="polite">
        {formatTimer(remaining)}
      </output>
      <div className="ff-timer-controls">
        <button
          type="button"
          disabled={running || remaining === 0}
          onClick={() => setState({ total, remaining, running: true })}
        >
          Start
        </button>
        <button
          type="button"
          disabled={!running}
          onClick={() => setState({ total, remaining, running: false })}
        >
          Pause
        </button>
        <button
          type="button"
          onClick={() => setState({ total, remaining: total, running: false })}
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
