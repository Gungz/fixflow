import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RepairBoard } from "./RepairBoard";
import { fixflowLibrary } from "./registry";

const FULL_BOARD = `root = Board([safety, branch, tools, timer, receipt])
safety = SafetyBanner("call_pro", "Gas smell detected. Stop and call a licensed technician.")
branch = DiagnosticBranch("Is the breaker tripped?", "Yes", "No")
tools = ToolsChecklist(["Multimeter", "Screwdriver"])
timer = StepTimer("Pressure settle", 90, "Wait 2 minutes before checking pressure.")
receipt = VerifyReceipt("Voltage drop", "11.8 V", "sbx_verify_123")`;

describe("OpenUI FixFlow component registry (T2)", () => {
  it("registers all six FixFlow components and exposes them in the prompt", () => {
    for (const name of [
      "SafetyBanner",
      "DiagnosticBranch",
      "ToolsChecklist",
      "StepTimer",
      "VerifyReceipt",
      "VideoGuide",
    ]) {
      expect(fixflowLibrary.components[name]).toBeDefined();
      expect(fixflowLibrary.prompt()).toContain(name);
    }
    expect(fixflowLibrary.root).toBe("Board");
  });

  it("renders all five components from OpenUI Lang markup", () => {
    const onToggleTool = vi.fn();
    const onBranch = vi.fn();

    render(
      <RepairBoard
        markup={FULL_BOARD}
        checkedTools={["Multimeter"]}
        onToggleTool={onToggleTool}
        onBranch={onBranch}
      />,
    );

    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent(/Gas smell detected/i);
    expect(banner).toHaveTextContent(/licensed technician/i);

    const yesButton = screen.getByRole("button", { name: "Yes" });
    const noButton = screen.getByRole("button", { name: "No" });
    expect(yesButton).toHaveStyle({ minHeight: "48px" });
    expect(noButton).toHaveStyle({ minHeight: "48px" });

    expect(screen.getByRole("checkbox", { name: "Multimeter" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Screwdriver" })).not.toBeChecked();

    expect(screen.getByText("Pressure settle")).toBeInTheDocument();
    expect(
      screen.getByText("Wait 2 minutes before checking pressure."),
    ).toBeInTheDocument();
    expect(screen.getByText("01:30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();

    expect(screen.getByText("Verified by FixFlow")).toBeInTheDocument();
    expect(screen.getByText("Voltage drop")).toBeInTheDocument();
    expect(screen.getByText("11.8 V")).toBeInTheDocument();
    expect(screen.getByText("sbx_verify_123")).toBeInTheDocument();
    expect(screen.queryByTestId("board-fallback")).not.toBeInTheDocument();
  });

  it("fires branch actions when a DiagnosticBranch button is tapped", async () => {
    const user = userEvent.setup();
    const onBranch = vi.fn();

    render(
      <RepairBoard
        markup={FULL_BOARD}
        checkedTools={[]}
        onToggleTool={vi.fn()}
        onBranch={onBranch}
      />,
    );

    await user.click(screen.getByRole("button", { name: "No" }));

    expect(onBranch).toHaveBeenCalledWith({
      question: "Is the breaker tripped?",
      answer: "No",
    });
  });

  it("disables branch buttons and shows a working state while an answer is submitting", async () => {
    const user = userEvent.setup();
    let finish: (() => void) | undefined;
    const onBranch = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    render(
      <RepairBoard
        markup={FULL_BOARD}
        checkedTools={[]}
        onToggleTool={vi.fn()}
        onBranch={onBranch}
      />,
    );

    const yesButton = screen.getByRole("button", { name: "Yes" });
    const noButton = screen.getByRole("button", { name: "No" });
    await user.click(yesButton);

    expect(onBranch).toHaveBeenCalledWith({
      question: "Is the breaker tripped?",
      answer: "Yes",
    });
    expect(yesButton).toBeDisabled();
    expect(noButton).toBeDisabled();
    expect(screen.getByText("Updating repair board…")).toBeInTheDocument();

    finish?.();
    await waitFor(() => expect(yesButton).not.toBeDisabled());
    expect(
      screen.queryByText("Updating repair board…"),
    ).not.toBeInTheDocument();
  });

  it("renders checked tools from persisted state and reports toggles (T4)", async () => {
    const user = userEvent.setup();
    const onToggleTool = vi.fn();
    const { rerender } = render(
      <RepairBoard
        markup={FULL_BOARD}
        checkedTools={["Multimeter"]}
        onToggleTool={onToggleTool}
        onBranch={vi.fn()}
      />,
    );

    const multimeter = screen.getByRole("checkbox", { name: "Multimeter" });
    const screwdriver = screen.getByRole("checkbox", { name: "Screwdriver" });
    expect(multimeter).toBeChecked();
    expect(screwdriver).not.toBeChecked();

    await user.click(screwdriver);
    expect(onToggleTool).toHaveBeenCalledWith("Screwdriver");

    rerender(
      <RepairBoard
        markup={FULL_BOARD}
        checkedTools={["Multimeter", "Screwdriver"]}
        onToggleTool={onToggleTool}
        onBranch={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: "Screwdriver" }),
    ).toBeChecked();
  });

  it("shows a safe fallback instead of crashing on invalid OpenUI markup", async () => {
    render(
      <RepairBoard
        markup={`root = NotARealComponent("oops")`}
        checkedTools={[]}
        onToggleTool={vi.fn()}
        onBranch={vi.fn()}
      />,
    );

    const fallback = await screen.findByTestId("board-fallback");
    expect(fallback).toHaveTextContent(/couldn't display this board/i);
  });

  it("renders source footers and an embedded video guide from markup", () => {
    const markup = `root = Board([safety, branch, video])
safety = SafetyBanner("caution", "Unplug the lamp first.")
branch = DiagnosticBranch("Does another outlet work?", "Yes", "No")
video = VideoGuide("Flickering light fix", "https://www.youtube.com/watch?v=nIQyVf7zzmw", "Watch before checking the bulb.")`;

    render(
      <RepairBoard
        markup={markup}
        checkedTools={[]}
        provenance={{
          manual: { url: "https://example.com/manual", title: "Lamp Manual" },
        }}
        onToggleTool={vi.fn()}
        onBranch={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("link", { name: /lamp manual/i }),
    ).toHaveAttribute("href", "https://example.com/manual");
    expect(screen.getAllByText("FixFlow safety rules").length).toBeGreaterThan(0);
    expect(screen.getAllByText("AI guidance").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Nebius/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Luxor/i)).not.toBeInTheDocument();
    expect(
      screen.getByTitle("Flickering light fix"),
    ).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/nIQyVf7zzmw",
    );
  });

  it("shows a waiting state for empty markup instead of the error fallback", () => {
    render(
      <RepairBoard
        markup=""
        checkedTools={[]}
        onToggleTool={vi.fn()}
        onBranch={vi.fn()}
      />,
    );

    expect(screen.getByTestId("board-waiting")).toBeInTheDocument();
    expect(screen.queryByTestId("board-fallback")).not.toBeInTheDocument();
  });
});
