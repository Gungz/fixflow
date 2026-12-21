const HTTP_URL_PATTERN = /https?:\/\/[^\s<>"']+/i;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}]+$/;

export function detectFirstUrl(text: string): string | null {
  const match = text.match(HTTP_URL_PATTERN);
  if (!match) return null;
  const trimmed = match[0].replace(TRAILING_PUNCTUATION, "");
  if (!trimmed || !/^https?:\/\/.+/i.test(trimmed)) return null;
  return trimmed;
}
