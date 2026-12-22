import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SolvedCard } from "./SolvedCard";

describe("SolvedCard", () => {
  it("focuses the solved heading and sends selected chips with feedback text", async () => {
    const user = userEvent.setup();
    const onSendFeedback = vi.fn(async () => {});

    render(
      <SolvedCard
        onSendFeedback={onSendFeedback}
        onSkip={vi.fn(async () => {})}
        onReopen={vi.fn(async () => {})}
      />,
    );

    const heading = screen.getByRole("heading", { name: "Issue solved" });
    expect(heading).toHaveFocus();
    expect(
      screen.getByText(
        "You marked this as fixed. FixFlow stopped asking questions.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("What helped most? (optional)")).toBeInTheDocument();

    const howToCheck = screen.getByRole("button", { name: "How to Check" });
    const video = screen.getByRole("button", { name: "Video" });
    expect(howToCheck).toHaveAttribute("aria-pressed", "false");
    await user.click(howToCheck);
    await user.click(video);
    expect(howToCheck).toHaveAttribute("aria-pressed", "true");
    expect(video).toHaveAttribute("aria-pressed", "true");
    await user.click(video);
    expect(video).toHaveAttribute("aria-pressed", "false");

    await user.type(
      screen.getByLabelText("Anything confusing or missing?"),
      "The video link was helpful.",
    );
    await user.click(screen.getByRole("button", { name: "Send feedback" }));

    expect(onSendFeedback).toHaveBeenCalledWith({
      helpful: ["How to Check"],
      text: "The video link was helpful.",
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Thanks — feedback saved.",
    );
    expect(
      screen.queryByRole("button", { name: "Send feedback" }),
    ).not.toBeInTheDocument();
  });

  it("lets the user skip feedback without sending it", async () => {
    const user = userEvent.setup();
    const onSendFeedback = vi.fn(async () => {});
    const onSkip = vi.fn(async () => {});

    render(
      <SolvedCard
        onSendFeedback={onSendFeedback}
        onSkip={onSkip}
        onReopen={vi.fn(async () => {})}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Skip" }));

    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onSendFeedback).not.toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "No feedback sent.",
    );
    expect(
      screen.queryByRole("button", { name: "Send feedback" }),
    ).not.toBeInTheDocument();
  });

  it("reopens the diagnosis from the solved state", async () => {
    const user = userEvent.setup();
    const onReopen = vi.fn(async () => {});

    render(
      <SolvedCard
        onSendFeedback={vi.fn(async () => {})}
        onReopen={onReopen}
      />,
    );

    expect(
      screen.getByRole("link", { name: "Start a new diagnosis" }),
    ).toHaveAttribute("href", "/");
    await user.click(
      screen.getByRole("button", {
        name: "Not fixed after all? Continue diagnosis",
      }),
    );

    expect(onReopen).toHaveBeenCalledTimes(1);
  });

  it("shows saved feedback state on reload and reports save failures", async () => {
    const user = userEvent.setup();
    const onSendFeedback = vi.fn(async () => {
      throw new Error("network down");
    });
    const { rerender } = render(
      <SolvedCard
        onSendFeedback={onSendFeedback}
        onReopen={vi.fn(async () => {})}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Send feedback" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't save feedback\. try again\./i,
    );
    expect(
      screen.getByRole("button", { name: "Send feedback" }),
    ).not.toBeDisabled();

    rerender(
      <SolvedCard
        onSendFeedback={onSendFeedback}
        onReopen={vi.fn(async () => {})}
        feedbackSubmittedAt={123}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "Thanks — feedback saved.",
      );
    });
  });
});
