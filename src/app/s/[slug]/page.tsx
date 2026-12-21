"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ConvexGate } from "@/components/ConvexGate";
import type { BranchSelection } from "@/components/openui/context";
import { RepairBoard } from "@/components/openui/RepairBoard";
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

  if (view === undefined) {
    return <p className="ff-status">Loading repair board…</p>;
  }

  if (view === null) {
    return (
      <p className="ff-error" role="alert">
        Repair board not found.
      </p>
    );
  }

  const { session, events } = view;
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

  return (
    <main className="ff-shell">
      <header className="ff-topbar">
        <Link className="ff-brand" href="/">
          FixFlow
        </Link>
        <h1>{session.title}</h1>
        <p className="ff-share">
          Shareable board: <code>/s/{session.slug}</code>
        </p>
      </header>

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
        onToggleTool={(tool) => {
          void handleToggleTool(tool);
        }}
        onBranch={(selection) => handleBranch(selection)}
      />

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
