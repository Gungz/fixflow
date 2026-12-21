import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SourceFooter } from "./SourceFooter";
import { VideoGuideView } from "./VideoGuide";

describe("VideoGuide", () => {
  it("embeds a YouTube video through the privacy-enhanced player", () => {
    render(
      <VideoGuideView
        title="E4 error overview"
        url="https://www.youtube.com/watch?v=VNDfZEKwbAE"
        note="Watch before resetting the unit."
      />,
    );

    const iframe = screen.getByTitle("E4 error overview");
    expect(iframe.tagName).toBe("IFRAME");
    expect(iframe).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/VNDfZEKwbAE",
    );
    expect(
      screen.getByRole("link", { name: /open video/i }),
    ).toHaveAttribute(
      "href",
      "https://www.youtube.com/watch?v=VNDfZEKwbAE",
    );
    expect(screen.getByText("Watch before resetting the unit.")).toBeInTheDocument();
  });

  it("renders a native player for direct video files", () => {
    const { container } = render(
      <VideoGuideView
        title="Clip"
        url="https://cdn.example.com/clip.mp4"
      />,
    );

    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video).toHaveAttribute("src", "https://cdn.example.com/clip.mp4");
    expect(video).toHaveAttribute("controls");
  });

  it("shows a safe unavailable state for invalid URLs", () => {
    render(<VideoGuideView title="Broken" url="not-a-url" />);
    expect(screen.getByText("Video link unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("SourceFooter", () => {
  it("shows the safety rule source for safety banners", () => {
    render(<SourceFooter role="safety" />);
    expect(screen.getByText("Source")).toBeInTheDocument();
    expect(screen.getByText("FixFlow safety rules")).toBeInTheDocument();
  });

  it("links a step to the scraped manual and lists sandbox + AI provenance", () => {
    render(
      <SourceFooter
        role="step"
        provenance={{
          manual: {
            url: "https://example.com/manual",
            title: "Daikin Manual",
          },
          verification: {
            sandboxId: "sbx_real_1234567890",
            label: "Error code E4",
          },
          modelLabel: "Nebius AI",
        }}
      />,
    );

    const manualLink = screen.getByRole("link", {
      name: /daikin manual/i,
    });
    expect(manualLink).toHaveAttribute("href", "https://example.com/manual");
    expect(screen.getByText("Luxor Sandbox")).toBeInTheDocument();
    expect(screen.getByText("verified Error code E4")).toBeInTheDocument();
    expect(screen.getByText("Nebius AI")).toBeInTheDocument();
  });

  it("shows a compact sandbox id on receipt cards", () => {
    render(
      <SourceFooter
        role="receipt"
        provenance={{
          verification: { sandboxId: "sbx_real_1234567890" },
        }}
      />,
    );

    expect(screen.getByText("Luxor Sandbox")).toBeInTheDocument();
    expect(screen.getByText("sbx_real…7890")).toBeInTheDocument();
  });
});
