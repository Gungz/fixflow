"use client";

import { useAction, useMutation } from "convex/react";
import { ConvexGate } from "@/components/ConvexGate";
import { NewSessionForm } from "@/components/NewSessionForm";
import { api } from "../../convex/_generated/api";

function HomeInner() {
  const createSession = useMutation(api.sessions.create);
  const startDiagnosis = useAction(api.actions.startDiagnosis);

  return (
    <NewSessionForm
      createSession={async (input) => {
        const result = await createSession(input);
        void startDiagnosis({ sessionId: result.sessionId }).catch(() => {
          // The session board still renders its initial safe state if
          // diagnosis fails; the user can retry from the board.
        });
        return { slug: result.slug };
      }}
    />
  );
}

export default function Home() {
  return (
    <main id="main" className="ff-shell">
      <header className="ff-hero">
        <p className="ff-kicker">FixFlow</p>
        <h1>Text the Symptom. Get a Live Repair Board.</h1>
        <p>
          Describe what&apos;s broken or paste a manual URL. FixFlow turns it
          into one-tap diagnostic steps with safety checks and verified specs.
        </p>
      </header>

      <ConvexGate>
        <HomeInner />
      </ConvexGate>

      <p className="ff-hint">
        No login needed. Every session gets a shareable link you can send to a
        friend or technician.
      </p>
    </main>
  );
}
