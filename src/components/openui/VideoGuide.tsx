"use client";

import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { parseVideoUrl } from "@/lib/videos";

export function VideoGuideView({
  title,
  url,
  note,
  kicker = "Video for This Question",
  anchorId = "ff-step-video",
}: {
  title: string;
  url: string;
  note?: string;
  kicker?: string;
  anchorId?: string;
}) {
  const parsed = parseVideoUrl(url);
  const embeddable =
    parsed !== null &&
    (parsed.provider === "youtube" ||
      parsed.provider === "vimeo" ||
      parsed.provider === "direct");

  return (
    <section className="ff-video" id={anchorId} aria-label={kicker}>
      <header className="ff-video-head">
        <p className="ff-video-kicker">{kicker}</p>
        <h2>{title}</h2>
        {note ? <p className="ff-video-note">{note}</p> : null}
      </header>

      {embeddable && parsed ? (
        parsed.provider === "direct" ? (
          <div className="ff-video-frame">
            <video
              className="ff-video-player"
              controls
              playsInline
              preload="metadata"
              src={parsed.canonicalUrl}
              aria-label={title}
            />
          </div>
        ) : (
          <div className="ff-video-frame">
            <iframe
              className="ff-video-player"
              src={parsed.embedUrl ?? parsed.canonicalUrl}
              title={title}
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        )
      ) : null}

      <footer className="ff-video-foot">
        <span className="ff-source-chip ff-source-video">
          <span className="ff-source-icon" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none">
              <circle
                cx="8"
                cy="8"
                r="5.8"
                stroke="currentColor"
                strokeWidth="1.3"
              />
              <path d="m6.8 5.4 4 2.6-4 2.6z" fill="currentColor" />
            </svg>
          </span>
          <span className="ff-source-text">
            {parsed?.providerLabel ?? "Video"}
          </span>
        </span>
        {parsed ? (
          <a
            className="ff-video-link"
            href={parsed.canonicalUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open video <span aria-hidden="true">↗</span>
            <span className="ff-sr-only"> (opens in new tab)</span>
          </a>
        ) : (
          <span className="ff-video-link">Video link unavailable</span>
        )}
      </footer>
    </section>
  );
}

export const VideoGuide = defineComponent({
  name: "VideoGuide",
  description:
    "Optional step video card with an embedded player. FixFlow attaches up to two verified videos for the current question automatically; models must not invent VideoGuide entries. Always last.",
  props: z.object({
    title: z.string(),
    url: z.string(),
    note: z.string().optional(),
    kicker: z.string().optional(),
    anchorId: z.string().optional(),
  }),
  component: ({ props }) => (
    <VideoGuideView
      title={props.title}
      url={props.url}
      note={props.note}
      kicker={props.kicker}
      anchorId={props.anchorId}
    />
  ),
});
