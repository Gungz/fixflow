import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RepairBoard } from "./RepairBoard";

const GUIDED_BOARD = `root = Board([safety, branch, video])
safety = SafetyBanner("caution", "Keep the lamp unplugged while moving it.")
branch = DiagnosticBranch("Does the lamp flicker on another outlet?", "Yes, still flickers", "No, steady", "Plug a working lamp into another outlet and watch for 30 seconds.")
video = VideoGuide("Outlet walkthrough", "https://www.youtube.com/watch?v=outletVid1", "For: “Does the lamp flicker on another outlet?” · Transcript verified via Monid.")`;

const NEXT_BOARD = `root = Board([safety, branch])
safety = SafetyBanner("caution", "Switch off the lamp first.")
branch = DiagnosticBranch("After reseating the bulb, does the flicker stop?", "Yes, steady", "No, still flickers", "Switch off the lamp, let the bulb cool, then reseat it firmly.")`;

describe("Guided diagnostic board", () => {
  it("shows the how-to-check instruction, outcome labels, and video anchor", () => {
    render(
      <RepairBoard
        markup={GUIDED_BOARD}
        checkedTools={[]}
        videoStatus="ready"
        onBranch={vi.fn()}
      />,
    );

    expect(screen.getByText("How to Check")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Plug a working lamp into another outlet and watch for 30 seconds.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Video for This Question")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /watch how to check this/i }),
    ).toHaveAttribute("href", "#ff-step-video");

    const yesButton = screen.getByRole("button", {
      name: "Yes, still flickers",
    });
    expect(yesButton).toHaveAccessibleDescription(
      /plug a working lamp into another outlet/i,
    );
    expect(
      screen.getByRole("button", { name: "No, steady" }),
    ).toHaveAccessibleDescription(/choose the answer/i);
  });

  it("omits the video anchor when no verified step video exists", () => {
    const noVideoBoard = `root = Board([safety, branch])
safety = SafetyBanner("caution", "Keep the lamp unplugged.")
branch = DiagnosticBranch("Does the lamp flicker on another outlet?", "Yes, still flickers", "No, steady", "Plug a working lamp into another outlet.")`;

    render(
      <RepairBoard
        markup={noVideoBoard}
        checkedTools={[]}
        videoStatus="none"
        onBranch={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("link", { name: /watch how to check this/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Video for This Question")).not.toBeInTheDocument();
  });

  it("renders a pending skeleton while the step video resolves", () => {
    const noVideoBoard = `root = Board([safety, branch])
safety = SafetyBanner("caution", "Keep the lamp unplugged.")
branch = DiagnosticBranch("Does the lamp flicker on another outlet?", "Yes, still flickers", "No, steady", "Plug a working lamp into another outlet.")`;

    render(
      <RepairBoard
        markup={noVideoBoard}
        checkedTools={[]}
        videoStatus="pending"
        onBranch={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("status", { name: /video for this question/i }),
    ).toHaveTextContent(/finding a video for this question/i);
    expect(
      screen.getByRole("link", { name: /watch how to check this/i }),
    ).toHaveAttribute("href", "#ff-step-video");
  });

  it("moves focus to the new question after a branch answer resolves", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <RepairBoard
        markup={GUIDED_BOARD}
        checkedTools={[]}
        videoStatus="ready"
        onBranch={vi.fn()}
      />,
    );

    expect(document.activeElement).toBe(document.body);

    await user.click(
      screen.getByRole("button", { name: "Yes, still flickers" }),
    );
    rerender(
      <RepairBoard
        markup={NEXT_BOARD}
        checkedTools={[]}
        videoStatus="pending"
        onBranch={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          name: "After reseating the bulb, does the flicker stop?",
        }),
      ).toHaveFocus();
    });
  });

  it("keeps the board usable and shows an inline alert when a branch answer fails", async () => {
    const user = userEvent.setup();
    const onBranch = vi.fn(async () => {
      throw new Error("network down");
    });

    render(
      <RepairBoard
        markup={GUIDED_BOARD}
        checkedTools={[]}
        videoStatus="ready"
        onBranch={onBranch}
      />,
    );

    const yesButton = screen.getByRole("button", {
      name: "Yes, still flickers",
    });
    await user.click(yesButton);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't update the board\. try again\./i,
    );
    expect(yesButton).not.toBeDisabled();
    expect(
      screen.getByRole("heading", {
        name: "Does the lamp flicker on another outlet?",
      }),
    ).toBeInTheDocument();
    expect(screen.getByTitle("Outlet walkthrough")).toBeInTheDocument();
  });
});
