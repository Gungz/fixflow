"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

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
    <form className="ff-start-form" onSubmit={handleSubmit}>
      <label htmlFor="symptom">What&apos;s broken?</label>
      <textarea
        id="symptom"
        name="symptom"
        rows={3}
        value={symptom}
        onChange={(event) => setSymptom(event.target.value)}
        placeholder="e.g. Daikin AC blinking E4, or paste a manual URL"
        disabled={submitting}
      />
      {error ? (
        <p className="ff-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={submitting}>
        {submitting ? "Starting…" : "Start diagnosis"}
      </button>
    </form>
  );
}
