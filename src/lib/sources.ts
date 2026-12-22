import { detectFirstUrl } from "./url";

export type SourceKind = "manual" | "sandbox" | "ai" | "safety" | "video";

export type SourceChip = {
  kind: SourceKind;
  label: string;
  detail?: string;
  url?: string;
  excerpt?: string;
};

export type BoardProvenance = {
  manual?: { url: string; title?: string; excerpt?: string };
  verification?: { sandboxId: string; label?: string; value?: string };
};

export type SourceRole = "safety" | "receipt" | "step";

export function hostnameFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function shortId(value: string): string {
  if (value.length <= 14) return value;
  return `${value.slice(0, 8)}…${value.slice(-4)}`;
}

export function manualSourceChip(manual: {
  url: string;
  title?: string;
  excerpt?: string;
}): SourceChip {
  const host = hostnameFromUrl(manual.url);
  const title = manual.title?.replace(/\s+/g, " ").trim();
  const excerpt = manual.excerpt?.replace(/\s+/g, " ").trim();
  return {
    kind: "manual",
    label: title && title.length > 0 ? title : host || "Scraped source",
    detail: title && host && title !== host ? host : undefined,
    url: manual.url,
    ...(excerpt ? { excerpt } : {}),
  };
}

export function sourceChipsFor(
  role: SourceRole,
  provenance?: BoardProvenance | null,
): SourceChip[] {
  if (role === "safety") {
    return [
      { kind: "safety", label: "FixFlow safety rules", detail: "hazard gate" },
    ];
  }

  if (role === "receipt") {
    const chips: SourceChip[] = [];
    if (provenance?.manual) {
      chips.push(manualSourceChip(provenance.manual));
    }
    const sandboxId = provenance?.verification?.sandboxId;
    chips.push({
      kind: "sandbox",
      label: "FixFlow verification",
      detail: sandboxId ? shortId(sandboxId) : "live run",
    });
    return chips;
  }

  const chips: SourceChip[] = [];
  if (provenance?.manual) {
    chips.push(manualSourceChip(provenance.manual));
  }
  if (provenance?.verification) {
    const label = provenance.verification.label;
    chips.push({
      kind: "sandbox",
      label: "FixFlow verification",
      detail: label
        ? `verified ${label}`
        : shortId(provenance.verification.sandboxId),
    });
  }
  chips.push({
    kind: "ai",
    label: "AI guidance",
  });
  return chips;
}

export type ProvenanceEvent = {
  role: string;
  text: string;
  luxorRunId?: string;
};

export function buildBoardProvenance(input: {
  title: string;
  manualUrl?: string;
  manualTitle?: string;
  manualExcerpt?: string;
  events: ProvenanceEvent[];
}): BoardProvenance {
  const manualUrl =
    input.manualUrl?.trim() || detectFirstUrl(input.title) || undefined;
  const luxorEvent = [...input.events]
    .reverse()
    .find((event) => event.role === "luxor" && event.luxorRunId);

  let verification: BoardProvenance["verification"];
  if (luxorEvent?.luxorRunId) {
    const separator = luxorEvent.text.indexOf(": ");
    verification = {
      sandboxId: luxorEvent.luxorRunId,
      label:
        separator > 0 ? luxorEvent.text.slice(0, separator) : luxorEvent.text,
      value: separator > 0 ? luxorEvent.text.slice(separator + 2) : "",
    };
  }

  return {
    manual: manualUrl
      ? {
          url: manualUrl,
          title: input.manualTitle?.trim() || undefined,
          excerpt: input.manualExcerpt?.trim() || undefined,
        }
      : undefined,
    verification,
  };
}
