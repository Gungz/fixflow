import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../src/app/globals.css";
import { RepairBoard } from "../src/components/openui/RepairBoard";
import { SolvedCard } from "../src/components/openui/SolvedCard";
import type { VideoStatus } from "../src/components/openui/context";
import { canonicalizeBoardMarkup } from "../src/lib/board";
import { applyStepVideo, ensureReceipt } from "../src/lib/orchestrator";
import type { VideoGuideRef } from "../src/lib/videos";

type Scenario =
  | "lamp"
  | "no-video"
  | "two-videos"
  | "verified-video"
  | "failure"
  | "hazard"
  | "fallback";

type HarnessState = {
  step: 0 | 1;
  videoStatus: VideoStatus;
  toolsChecked: string[];
  solved: boolean;
  feedbackSubmitted: boolean;
  feedbackSkipped: boolean;
};

const OUTLET_VIDEO: VideoGuideRef = {
  title: "How to check if an outlet is causing flickering lights",
  url: "https://www.youtube.com/watch?v=outletVid1",
  note: "For: “Does the lamp flicker when plugged into a different outlet?” · Transcript verified via Monid · Lamp Tips.",
};

const OUTLET_VIDEO_TWO: VideoGuideRef = {
  title: "Outlet tester walkthrough for flickering lights",
  url: "https://www.youtube.com/watch?v=outletVid2",
  note: "For: “Does the lamp flicker when plugged into a different outlet?” · Transcript verified via Monid · Home Wiring.",
};

const TRANSCRIPT_RECEIPT = {
  label: "Outlet check shown in video",
  value:
    "“Plug a working lamp into another outlet and check if it flickers.” (source: https://www.youtube.com/watch?v=outletVid1)",
  sandboxId: "sbx_transcript_123",
};

const BULB_VIDEO: VideoGuideRef = {
  title: "How to reseat a light bulb safely",
  url: "https://www.youtube.com/watch?v=bulbVid222",
  note: "For: “After firmly reseating the bulb, does the flicker stop?” · Transcript verified via Monid · Bulb Tips.",
};

const TURN_ONE_BOARD = `root = Board([safety, branch, tools])
safety = SafetyBanner("caution", "Keep the lamp unplugged while moving it between outlets.")
branch = DiagnosticBranch("Does the lamp flicker when plugged into a different outlet?", "Yes, still flickers", "No, steady", "Plug a working lamp into the same outlet. If it also flickers, the outlet is the likely cause. Keep the lamp unplugged while moving it.")
tools = ToolsChecklist(["Working lamp", "Spare bulb"])`;

const TURN_TWO_BOARD = `root = Board([safety, branch, tools])
safety = SafetyBanner("caution", "Switch off and unplug the lamp before touching the bulb.")
branch = DiagnosticBranch("After firmly reseating the bulb, does the flicker stop?", "Yes, steady", "No, still flickers", "Switch off the lamp, let the bulb cool, then reseat it firmly. Turn it back on and watch for 30 seconds.")
tools = ToolsChecklist(["Spare bulb", "Dry cloth"])`;

const HAZARD_BOARD = `root = Board([safety])
safety = SafetyBanner("call_pro", "Potential gas hazard detected. Stop and contact a licensed technician before continuing.")`;

const FALLBACK_BOARD = `root = Board([safety, branch])
safety = SafetyBanner("safe", "Start with a safe visual check and confirm the device is powered off before touching anything.")
branch = DiagnosticBranch("The AI guide failed. Is it better or worse now?", "Better", "Worse", "Tap an answer to retry the AI guide, or type what changed in your own words.")`;

function parseScenario(value: string | null): Scenario {
  if (
    value === "no-video" ||
    value === "two-videos" ||
    value === "verified-video" ||
    value === "failure" ||
    value === "hazard" ||
    value === "fallback" ||
    value === "lamp"
  ) {
    return value;
  }
  return "lamp";
}

function sleep(ms: number) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

type E2eWindow = Window & {
  __e2eHoldBranch?: boolean;
  __e2eReleaseBranch?: () => void;
  __e2eHoldVideo?: boolean;
  __e2eReleaseVideo?: () => void;
};

async function waitForBranchStep() {
  const e2eWindow = window as E2eWindow;
  if (e2eWindow.__e2eHoldBranch) {
    await new Promise<void>((resolve) => {
      e2eWindow.__e2eReleaseBranch = resolve;
    });
    return;
  }
  await sleep(700);
}

function loadState(storageKey: string, scenario: Scenario): HarnessState {
  const fallback: HarnessState = {
    step: 0,
    videoStatus: scenario === "hazard" ? "none" : "pending",
    toolsChecked: [],
    solved: false,
    feedbackSubmitted: false,
    feedbackSkipped: false,
  };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HarnessState>;
    const step = parsed.step === 1 ? 1 : 0;
    const videoStatus: VideoStatus =
      parsed.videoStatus === "ready" ||
      parsed.videoStatus === "none" ||
      parsed.videoStatus === "pending"
        ? parsed.videoStatus
        : fallback.videoStatus;
    const toolsChecked = Array.isArray(parsed.toolsChecked)
      ? parsed.toolsChecked.filter((item): item is string => typeof item === "string")
      : [];
    return {
      step,
      videoStatus,
      toolsChecked,
      solved: parsed.solved === true,
      feedbackSubmitted: parsed.feedbackSubmitted === true,
      feedbackSkipped: parsed.feedbackSkipped === true,
    };
  } catch {
    return fallback;
  }
}

function Harness() {
  const params = new URLSearchParams(window.location.search);
  const scenario = parseScenario(params.get("scenario"));
  const sid = params.get("sid") ?? "default";
  const storageKey = `fixflow-e2e:${sid}`;

  const [state, setState] = useState<HarnessState>(() =>
    loadState(storageKey, scenario),
  );
  const [isGenerating, setIsGenerating] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Storage is best-effort in the harness.
    }
  }, [state, storageKey]);

  useEffect(() => {
    if (scenario === "hazard" || state.videoStatus !== "pending") return;
    const e2eWindow = window as E2eWindow;
    const resolveVideo = () => {
      setState((previous) => {
        if (previous.videoStatus !== "pending") return previous;
        const shouldHaveVideo =
          previous.step === 0 || scenario !== "no-video";
        return {
          ...previous,
          videoStatus: shouldHaveVideo ? "ready" : "none",
        };
      });
    };
    if (e2eWindow.__e2eHoldVideo) {
      e2eWindow.__e2eReleaseVideo = resolveVideo;
      return () => {
        if (e2eWindow.__e2eReleaseVideo === resolveVideo) {
          e2eWindow.__e2eReleaseVideo = undefined;
        }
      };
    }
    const timer = window.setTimeout(resolveVideo, 650);
    return () => window.clearTimeout(timer);
  }, [scenario, state.videoStatus, state.step]);

  async function advanceBoard() {
    if (scenario === "failure") {
      await sleep(550);
      throw new Error("Mocked branch failure");
    }
    setIsGenerating(true);
    try {
      await waitForBranchStep();
      setState((previous) => ({
        ...previous,
        step: 1,
        videoStatus: scenario === "no-video" ? "none" : "pending",
      }));
    } finally {
      setIsGenerating(false);
    }
  }

  async function markSolved() {
    setState((previous) => ({
      ...previous,
      solved: true,
      videoStatus: previous.videoStatus === "pending" ? "none" : previous.videoStatus,
    }));
  }

  function handleToggleTool(tool: string) {
    setState((previous) => ({
      ...previous,
      toolsChecked: previous.toolsChecked.includes(tool)
        ? previous.toolsChecked.filter((item) => item !== tool)
        : [...previous.toolsChecked, tool],
    }));
  }

  const baseBoard =
    scenario === "hazard"
      ? HAZARD_BOARD
      : scenario === "fallback" && state.step === 0
        ? FALLBACK_BOARD
        : state.step === 0
          ? TURN_ONE_BOARD
          : TURN_TWO_BOARD;
  const stepVideo: VideoGuideRef | VideoGuideRef[] | null =
    scenario === "hazard" ||
    (scenario === "fallback" && state.step === 0) ||
    state.videoStatus !== "ready"
      ? null
      : state.step === 0
        ? scenario === "two-videos"
          ? [OUTLET_VIDEO, OUTLET_VIDEO_TWO]
          : OUTLET_VIDEO
        : scenario === "no-video"
          ? null
          : BULB_VIDEO;
  const withVideo = applyStepVideo(baseBoard, stepVideo);
  const markup =
    scenario === "verified-video"
      ? canonicalizeBoardMarkup(ensureReceipt(withVideo, TRANSCRIPT_RECEIPT))
      : withVideo;

  return (
    <main id="main" className="ff-shell">
      <header className="ff-topbar">
        <p className="ff-kicker">FixFlow</p>
        <h1>My lamp flickers when I switch it on</h1>
        <p className="ff-share">
          Shareable board: <code translate="no">/s/e2e-{sid}</code>
        </p>
      </header>

      {state.solved ? (
        <SolvedCard
          onSendFeedback={async () => {
            setState((previous) => ({
              ...previous,
              feedbackSubmitted: true,
              feedbackSkipped: false,
            }));
          }}
          onSkip={async () => {
            setState((previous) => ({
              ...previous,
              feedbackSkipped: true,
            }));
          }}
          onReopen={async () => {
            setState((previous) => ({
              ...previous,
              solved: false,
            }));
          }}
          feedbackSubmittedAt={state.feedbackSubmitted ? 1 : null}
          feedbackSkippedAt={state.feedbackSkipped ? 1 : null}
        />
      ) : (
        <>
          {isGenerating ? (
            <p className="ff-status ff-status-working" role="status">
              <span className="ff-spinner" aria-hidden="true" />
              Updating repair board…
            </p>
          ) : null}

          <RepairBoard
            markup={markup}
            checkedTools={state.toolsChecked}
            isGenerating={isGenerating}
            videoStatus={scenario === "hazard" ? "none" : state.videoStatus}
            onToggleTool={handleToggleTool}
            onBranch={scenario === "hazard" ? undefined : advanceBoard}
            onReply={scenario === "hazard" ? undefined : advanceBoard}
            onSolved={scenario === "hazard" ? undefined : markSolved}
          />
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
