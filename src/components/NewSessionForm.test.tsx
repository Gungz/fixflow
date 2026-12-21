import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NewSessionForm } from "./NewSessionForm";

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

describe("NewSessionForm (T1)", () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  it("creates a web session and navigates to the shareable board", async () => {
    const user = userEvent.setup();
    const createSession = vi.fn().mockResolvedValue({
      slug: "daikin-ac-e4-abc123",
    });

    render(<NewSessionForm createSession={createSession} />);

    await user.type(
      screen.getByLabelText(/what's broken/i),
      "Daikin AC blinking E4",
    );
    await user.click(
      screen.getByRole("button", { name: /start diagnosis/i }),
    );

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/s/daikin-ac-e4-abc123");
    });
    expect(createSession).toHaveBeenCalledWith({
      symptom: "Daikin AC blinking E4",
      source: "web",
    });
  });

  it("requires a symptom before creating a session", async () => {
    const user = userEvent.setup();
    const createSession = vi.fn();

    render(<NewSessionForm createSession={createSession} />);
    await user.click(
      screen.getByRole("button", { name: /start diagnosis/i }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /enter a symptom/i,
    );
    expect(createSession).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("shows an error and stays on the page when session creation fails", async () => {
    const user = userEvent.setup();
    const createSession = vi
      .fn()
      .mockRejectedValue(new Error("Backend unavailable"));

    render(<NewSessionForm createSession={createSession} />);
    await user.type(screen.getByLabelText(/what's broken/i), "Outlet is dead");
    await user.click(
      screen.getByRole("button", { name: /start diagnosis/i }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Backend unavailable",
    );
    expect(pushMock).not.toHaveBeenCalled();
  });
});
