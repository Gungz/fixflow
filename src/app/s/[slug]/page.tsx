"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ConvexGate } from "@/components/ConvexGate";
import type {
  BranchSelection,
  FreeformReply,
} from "@/components/openui/context";
import { RepairBoard } from "@/components/openui/RepairBoard";
import { SolvedCard } from "@/components/openui/SolvedCard";
import { extractVideoGuide } from "@/lib/board";
import { buildBoardProvenance } from "@/lib/sources";
import { api } from "../../../../convex/_generated/api";

function eventRoleLabel(role: string): string {
  switch (role) {
    case "user":
      return "you";
    case "agent":
      return "FixFlow";
    case "luxor":
      return "verification";
    default:
      return role;
  }
}

function SessionInner() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params.slug === "string" ? params.slug : "";
  const view = useQuery(api.sessions.getBySlug, slug ? { slug } : "skip");
  const toggleTool = useMutation(api.sessions.toggleTool);
  const submitBranch = useAction(api.actions.submitBranch);
  const submitReply = useAction(api.actions.submitReply);
  const markSolved = useMutation(api.sessions.markSolved);
  const submitFeedback = useMutation(api.sessions.submitFeedback);
  const skipFeedback = useMutation(api.sessions.skipFeedback);
  const reopenSession = useMutation(api.sessions.reopenSession);

  if (view === undefined) {
    return (
      <main id="main" className="ff-shell">
        <p className="ff-status" role="status" aria-live="polite">
          Loading repair board…
        </p>
      </main>
    );
  }

  if (view === null) {
    return (
      <main id="main" className="ff-shell">
        <p className="ff-error" role="alert">
          Repair board not found.{" "}
          <Link className="ff-brand" href="/">
            Start a new diagnosis
          </Link>
        </p>
      </main>
    );
  }

  const { session, events } = view;
  // Legacy sessions predate videoStatus; derive it from their stored board.
  const videoStatus =
    session.videoStatus ??
    (extractVideoGuide(session.openuiMarkup) ? "ready" : "none");
  const provenance = buildBoardProvenance({
    title: session.title,
    manualUrl: session.manualUrl,
    manualTitle: session.manualTitle,
    manualExcerpt: session.manualExcerpt,
    events,
  });

  async function handleToggleTool(tool: string) {
    await toggleTool({ sessionId: session._id, tool });
  }

  async function handleBranch(selection: BranchSelection) {
    await submitBranch({
      sessionId: session._id,
      question: selection.question,
      answer: selection.answer,
    });
  }

  async function handleReply(reply: FreeformReply) {
    await submitReply({
      sessionId: session._id,
      question: reply.question,
      text: reply.text,
    });
  }

  return (
    <main id="main" className="ff-shell">
      <header className="ff-topbar">
        <Link className="ff-brand" href="/">
          FixFlow
        </Link>
        <h1>{session.title}</h1>
        <p className="ff-share">
          Shareable board: <code translate="no">/s/{session.slug}</code>
        </p>
      </header>

      {session.status === "resolved" ? (
        <SolvedCard
          onSendFeedback={async (feedback) => {
            await submitFeedback({
              sessionId: session._id,
              helpful: feedback.helpful,
              ...(feedback.text ? { text: feedback.text } : {}),
            });
          }}
          onSkip={async () => {
            await skipFeedback({ sessionId: session._id });
          }}
          onReopen={async () => {
            await reopenSession({ sessionId: session._id });
          }}
          feedbackSubmittedAt={session.feedbackSubmittedAt ?? null}
          feedbackSkippedAt={session.feedbackSkippedAt ?? null}
          initialHelpful={session.feedbackHelpful ?? []}
          initialText={session.feedbackText ?? ""}
        />
      ) : (
        <>
          {session.isGenerating ? (
            <p className="ff-status ff-status-working" role="status">
              <span className="ff-spinner" aria-hidden="true" />
              Updating repair board…
            </p>
          ) : null}

          <RepairBoard
            markup={session.openuiMarkup}
            checkedTools={session.toolsChecked}
            provenance={provenance}
            isGenerating={session.isGenerating}
            videoStatus={videoStatus}
            onToggleTool={(tool) => {
              void handleToggleTool(tool);
            }}
            onBranch={(selection) => handleBranch(selection)}
            onReply={(reply) => handleReply(reply)}
            onSolved={async () => {
              await markSolved({ sessionId: session._id });
            }}
          />
        </>
      )}

      <section className="ff-events" aria-label="Session history">
        <h2>History</h2>
        {events.length === 0 ? (
          <p>No events yet.</p>
        ) : (
          <ol>
            {events.map((event) => (
              <li key={event._id}>
                <span className="ff-event-meta">
                  {eventRoleLabel(event.role)} · {event.channel}
                </span>{" "}
                {event.text}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}

export default function SessionPage() {
  return (
    <ConvexGate>
      <SessionInner />
    </ConvexGate>
  );
}
