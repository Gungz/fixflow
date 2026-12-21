import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StepTimerView } from "./StepTimer";

describe("StepTimer (T5)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts down, pauses, resumes, resets, and stops at zero", () => {
    render(
      <StepTimerView
        title="Power cycle"
        durationSeconds={90}
        instruction="Unplug the unit for 90 seconds."
      />,
    );

    expect(screen.getByText("Power cycle")).toBeInTheDocument();
    expect(
      screen.getByText("Unplug the unit for 90 seconds."),
    ).toBeInTheDocument();
    expect(screen.getByText("01:30")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText("01:27")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText("01:27")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    act(() => {
      vi.advanceTimersByTime(87000);
    });
    expect(screen.getByText("00:00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText("00:00")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByText("01:30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
  });
});
