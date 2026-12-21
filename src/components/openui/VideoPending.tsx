"use client";

export function VideoPendingCard() {
  return (
    <section
      className="ff-video ff-video-pending"
      id="ff-step-video"
      aria-label="Video for this question"
      role="status"
      aria-live="polite"
    >
      <header className="ff-video-head">
        <p className="ff-video-kicker">Video for This Question</p>
        <div
          className="ff-video-skeleton ff-video-skeleton-title"
          aria-hidden="true"
        />
        <div
          className="ff-video-skeleton ff-video-skeleton-line"
          aria-hidden="true"
        />
      </header>
      <div
        className="ff-video-frame ff-video-skeleton-frame"
        aria-hidden="true"
      />
      <p className="ff-video-pending-text">
        <span className="ff-spinner" aria-hidden="true" />
        Finding a video for this question…
      </p>
    </section>
  );
}
