import type { Api, Model, ProviderStreams, StreamOptions } from "@earendil-works/pi-ai";
import { openAICodexResponsesApi } from "@earendil-works/pi-ai/api/openai-codex-responses.lazy";

const AFFECTED_MODELS = new Set(["gpt-6.2-sol", "gpt-6.2-astra"]);
const OFFICIAL_CODEX_ENDPOINT = /^https:\/\/chatgpt\.com\/backend-api(?:\/codex(?:\/responses)?)?\/*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withCacheableSystemPrompt(model: Model<Api>, options?: StreamOptions): StreamOptions | undefined {
  if (!AFFECTED_MODELS.has(model.id) || !OFFICIAL_CODEX_ENDPOINT.test(model.baseUrl)) return options;

  return {
    ...options,
    onPayload: async (payload, requestModel) => {
      // Let callers see the original payload and keep any deliberate override.
      const originalInstructions = isRecord(payload) ? payload.instructions : undefined;
      const replacement = await options?.onPayload?.(payload, requestModel);
      const body = replacement === undefined ? payload : replacement;
      if (
        !isRecord(body) || body.model !== requestModel.id || !Array.isArray(body.input) ||
        typeof originalInstructions !== "string" || !originalInstructions || body.instructions !== originalInstructions
      ) {
        return replacement;
      }

      const { instructions, input, ...rest } = body;
      // GPT-6.2 excludes top-level instructions from its cacheable prefix.
      // Keep native tool declarations at the head, ahead of message items.
      const first = input[0];
      const offset = isRecord(first) && first.type === "additional_tools" ? 1 : 0;
      return {
        ...rest,
        input: [
          ...input.slice(0, offset),
          { type: "message", role: "developer", content: instructions },
          ...input.slice(offset),
        ],
      };
    },
  };
}

/** Keep the workaround at registration so it runs before SSE or WebSocket continuation. */
export function desktopCodexResponsesApi(): ProviderStreams {
  const adapter = openAICodexResponsesApi();
  return {
    ...adapter,
    stream: (model, context, options) => adapter.stream(model, context, withCacheableSystemPrompt(model, options)),
    streamSimple: (model, context, options) => adapter.streamSimple(model, context, withCacheableSystemPrompt(model, options)),
  };
}
