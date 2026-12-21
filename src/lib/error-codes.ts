// Error-code meanings and citations are not stored in the app. They are fetched
// dynamically from repair sources (for example via Firecrawl search + scrape)
// and verified against the fetched source text.

export const ERROR_CODE_DATASET_VERSION = "2026-12-21";

export type ErrorCodeEntry = {
  code: string;
  meaning: string;
  sourceTitle: string;
  sourceUrl: string;
};

export const ERROR_CODE_DATASET: Record<string, ErrorCodeEntry> = {};

export function getErrorCodeEntry(code: string): ErrorCodeEntry | null {
  return ERROR_CODE_DATASET[code.toUpperCase()] ?? null;
}

export function errorCodeDatasetSnapshot(): {
  version: string;
  codes: Record<string, ErrorCodeEntry>;
} {
  return {
    version: ERROR_CODE_DATASET_VERSION,
    codes: ERROR_CODE_DATASET,
  };
}
