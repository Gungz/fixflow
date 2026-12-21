"use client";

import type {
  BoardProvenance,
  SourceChip,
  SourceKind,
  SourceRole,
} from "@/lib/sources";
import { sourceChipsFor } from "@/lib/sources";

function SourceIcon({ kind }: { kind: SourceKind }) {
  switch (kind) {
    case "manual":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none">
          <path
            d="M3 2.5h6.5L12.5 5.5v8H3z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M5.5 7.2h4.8M5.5 9.6h4.8"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "sandbox":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none">
          <path
            d="M8 1.8 12.8 3.4v4.1c0 3-2 5.1-4.8 6.7-2.8-1.6-4.8-3.7-4.8-6.7V3.4z"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path
            d="m5.5 8 1.8 1.8L10.7 6"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "safety":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none">
          <path
            d="M8 2 14 13H2z"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path
            d="M8 6v3.2M8 11.2v.4"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
    case "video":
      return (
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
      );
    default:
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none">
          <path
            d="M8 1.8 9.3 5.6 13 7l-3.7 1.4L8 12.2 6.7 8.4 3 7l3.7-1.4z"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path
            d="M12.5 10.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"
            fill="currentColor"
          />
        </svg>
      );
  }
}

export function SourceFooter({
  role,
  provenance,
}: {
  role: SourceRole;
  provenance?: BoardProvenance | null;
}) {
  const sources = sourceChipsFor(role, provenance);
  const receiptExcerpt =
    role === "receipt"
      ? provenance?.manual?.excerpt?.replace(/\s+/g, " ").trim()
      : undefined;

  return (
    <footer className="ff-source" aria-label="Source of recommendation">
      <span className="ff-source-label">Source</span>
      <span className="ff-source-chips">
        {sources.map((source: SourceChip, index: number) => {
          const title = [source.label, source.detail, source.excerpt]
            .filter(Boolean)
            .join(" · ");
          const content = (
            <>
              <span className="ff-source-icon" aria-hidden="true">
                <SourceIcon kind={source.kind} />
              </span>
              <span className="ff-source-text">{source.label}</span>
              {source.detail ? (
                <span className="ff-source-detail">{source.detail}</span>
              ) : null}
              {source.url ? (
                <span className="ff-source-arrow" aria-hidden="true">
                  ↗
                </span>
              ) : null}
            </>
          );

          return source.url ? (
            <a
              key={`${source.kind}-${index}`}
              className={`ff-source-chip ff-source-${source.kind}`}
              href={source.url}
              target="_blank"
              rel="noreferrer"
              title={title}
              aria-label={`${title} (opens in new tab)`}
            >
              {content}
              <span className="ff-sr-only"> (opens in new tab)</span>
            </a>
          ) : (
            <span
              key={`${source.kind}-${index}`}
              className={`ff-source-chip ff-source-${source.kind}`}
              title={title}
              aria-label={title}
            >
              {content}
            </span>
          );
        })}
      </span>
      {receiptExcerpt ? (
        <span className="ff-source-excerpt">“{receiptExcerpt}”</span>
      ) : null}
    </footer>
  );
}
