import { isLikelyValidBoard } from "./board";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type NebiusClientOptions = {
  apiKey: string;
  model?: string;
  baseURL?: string;
  fetchImpl?: typeof fetch;
};

export type GenerateBoardInput = {
  messages: ChatMessage[];
  onToken?: (partial: string) => void;
};

const DEFAULT_BASE_URL = "https://api.tokenfactory.nebius.com/v1/";
export const DEFAULT_NEBIUS_MODEL = "zai-org/GLM-5.3-Flash";

export function createNebiusClient({
  apiKey,
  model,
  baseURL = DEFAULT_BASE_URL,
  fetchImpl = fetch,
}: NebiusClientOptions) {
  const modelId = model?.trim() || DEFAULT_NEBIUS_MODEL;
  const endpoint = `${baseURL.replace(/\/+$/, "")}/chat/completions`;

  async function post(messages: ChatMessage[], stream: boolean): Promise<Response> {
    if (!apiKey) {
      throw new Error("NEBIUS_API_KEY is not configured");
    }
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: modelId, messages, stream }),
    });
    if (!response.ok) {
      throw new Error(`Nebius request failed (${response.status})`);
    }
    return response;
  }

  return {
    async generateBoard({
      messages,
      onToken,
    }: GenerateBoardInput): Promise<string> {
      const fetchWithoutStreaming = async (): Promise<string> => {
        const response = await post(messages, false);
        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        return payload.choices?.[0]?.message?.content ?? "";
      };

      const response = await post(messages, true);

      if (!response.body) {
        const text = await response.text();
        const content =
          extractContentFromSse(text) || extractContentFromJson(text);
        if (content && isLikelyValidBoard(content)) {
          onToken?.(content);
          return content;
        }
        const fallback = await fetchWithoutStreaming();
        if (fallback.trim()) {
          onToken?.(fallback);
          return fallback;
        }
        if (content) onToken?.(content);
        return content;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) return;
        const data = trimmed.slice(5).trim();
        if (!data || data === "[DONE]") return;
        try {
          const parsed = JSON.parse(data) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const token = parsed.choices?.[0]?.delta?.content;
          if (token) {
            accumulated += token;
            onToken?.(accumulated);
          }
        } catch {
          // Ignore malformed SSE keepalive/comment lines.
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIndex = buffer.indexOf("\n");
        while (newlineIndex !== -1) {
          handleLine(buffer.slice(0, newlineIndex));
          buffer = buffer.slice(newlineIndex + 1);
          newlineIndex = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);

      if (isLikelyValidBoard(accumulated)) return accumulated;

      const fallback = await fetchWithoutStreaming();
      if (fallback.trim()) {
        onToken?.(fallback);
        return fallback;
      }
      return accumulated;
    },

    async generateVerificationPlan({
      messages,
    }: {
      messages: ChatMessage[];
    }): Promise<string> {
      const response = await post(messages, false);
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return payload.choices?.[0]?.message?.content ?? "";
    },
  };
}

function extractContentFromSse(text: string): string {
  let accumulated = "";
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const parsed = JSON.parse(data) as {
        choices?: Array<{ delta?: { content?: string } }>;
      };
      const token = parsed.choices?.[0]?.delta?.content;
      if (token) accumulated += token;
    } catch {
      // Ignore malformed lines.
    }
  }
  return accumulated;
}

function extractContentFromJson(text: string): string {
  try {
    const parsed = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return parsed.choices?.[0]?.message?.content ?? "";
  } catch {
    return "";
  }
}
