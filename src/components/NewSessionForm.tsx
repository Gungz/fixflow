"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

export type CreateSessionInput = {
  symptom: string;
  source: "web" | "linq";
};

export type CreateSessionResult = {
  slug: string;
};

export type NewSessionFormProps = {
  createSession: (input: CreateSessionInput) => Promise<CreateSessionResult>;
};

export function NewSessionForm({ createSession }: NewSessionFormProps) {
  const router = useRouter();
  const [symptom, setSymptom] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!symptom.trim() || submitting) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [symptom, submitting]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = symptom.trim();
    if (!trimmed) {
      setError("Enter a symptom or paste a manual URL.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const result = await createSession({ symptom: trimmed, source: "web" });
      router.push(`/s/${result.slug}`);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not start a diagnosis. Try again.",
      );
      setSubmitting(false);
    }
  }

  return (
    <form
      className="ff-start-form"
      onSubmit={handleSubmit}
      aria-busy={submitting}
    >
      <label htmlFor="symptom">What&apos;s Broken?</label>
      <textarea
        id="symptom"
        name="symptom"
        rows={3}
        value={symptom}
        onChange={(event) => setSymptom(event.target.value)}
        placeholder="e.g. Daikin AC blinking E4, or paste a manual URL…"
        autoComplete="off"
        disabled={submitting}
      />
      {error ? (
        <p className="ff-error" role="alert" tabIndex={-1} ref={errorRef}>
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={submitting}>
        {submitting ? (
          <>
            <span className="ff-spinner" aria-hidden="true" />
            Starting…
          </>
        ) : (
          "Start Diagnosis"
        )}
      </button>
    </form>
  );
}
