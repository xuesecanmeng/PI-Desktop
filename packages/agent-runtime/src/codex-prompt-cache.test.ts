import { zstdDecompressSync } from "node:zlib";
import type { FetchFunction, Model } from "@earendil-works/pi-ai";
import { closeOpenAICodexWebSocketSessions } from "@earendil-works/pi-ai/api/openai-codex-responses";
import { Type } from "typebox";
import { describe, expect, it, vi } from "vitest";
import {
  buildProviderModel,
  createProviderModels,
  type RuntimeProviderConfig,
} from "./provider-binding.js";

const SYSTEM_PROMPT = "Keep these project rules intact.\nUse small, tested changes.";
const API_KEY = `e30.${Buffer.from(JSON.stringify({
  "https://api.openai.com/auth": { chatgpt_account_id: "offline-test-account" },
})).toString("base64url")}.offline-signature`;

function codexFixture(modelId: string, baseUrl?: string) {
  const provider: RuntimeProviderConfig = {
    id: "codex-fixture",
    name: "Codex fixture",
    apiStyle: "openai_codex_responses",
    vendorKey: "openai-codex",
    modelId,
    baseUrl,
    apiKey: "",
    resolveAuth: async () => ({ apiKey: API_KEY }),
    supportsReasoning: true,
    supportedThinkingLevels: ["off", "low"],
  };
  const model = buildProviderModel(provider);
  return { model, models: createProviderModels(provider, model) };
}

function responseEvents(turn: number) {
  const item = {
    type: "message",
    id: `msg_fixture_${turn}`,
    status: "completed",
    role: "assistant",
    content: [{ type: "output_text", text: "OK", annotations: [] }],
  };
  return [
    { type: "response.output_item.added", output_index: 0, item },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: {
      id: `resp_fixture_${turn}`, status: "completed", output: [item],
    } },
  ];
}

function captureSse() {
  const requests: Array<Record<string, unknown>> = [];
  const fetch: FetchFunction = async (_url, init) => {
    const body = init?.body;
    const json = new Headers(init?.headers).get("content-encoding") === "zstd" && body instanceof Uint8Array
      ? zstdDecompressSync(body).toString("utf8")
      : String(body);
    requests.push(JSON.parse(json));
    const data = responseEvents(requests.length).map(event => `data: ${JSON.stringify(event)}\n\n`).join("");
    return new Response(data, { headers: { "content-type": "text/event-stream" } });
  };
  return { requests, fetch };
}

function developer(text: string) {
  return { type: "message", role: "developer", content: text };
}

const firstQuestion = { role: "user", content: "First question", timestamp: 1 } as const;
const secondQuestion = { role: "user", content: "Second question", timestamp: 2 } as const;
const thirdQuestion = { role: "user", content: "Third question", timestamp: 3 } as const;

function captureWebSocket() {
  const urls: string[] = [];
  const requests: Array<Record<string, unknown>> = [];
  class FixtureWebSocket extends EventTarget {
    readyState = 0;

    constructor(url: string) {
      super();
      urls.push(url);
      queueMicrotask(() => {
        this.readyState = 1;
        this.dispatchEvent(new Event("open"));
      });
    }

    send(json: string) {
      requests.push(JSON.parse(json));
      const events = responseEvents(requests.length);
      setImmediate(() => {
        for (const event of events) {
          this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(event) }));
        }
      });
    }

    close() {
      this.readyState = 3;
      this.dispatchEvent(new Event("close"));
    }
  }
  vi.stubGlobal("WebSocket", FixtureWebSocket);
  return { urls, requests };
}

describe("Desktop Codex prompt placement", () => {
  it.each(["gpt-6.2-sol", "gpt-6.2-astra"])("keeps the system prompt in the SSE prefix for %s", async modelId => {
    const { model, models } = codexFixture(modelId);
    const { fetch, requests } = captureSse();
    const options = { fetch, sessionId: "codex-sse-session", transport: "sse" as const };
    const first = await models.completeSimple(model, { systemPrompt: SYSTEM_PROMPT, messages: [firstQuestion] }, options);
    expect(first.stopReason, first.errorMessage).toBe("stop");
    const second = await models.stream(model, {
      systemPrompt: SYSTEM_PROMPT, messages: [firstQuestion, first, secondQuestion],
    }, options).result();
    expect(second.stopReason, second.errorMessage).toBe("stop");

    expect(requests).toHaveLength(2);
    for (const request of requests) {
      expect(request).not.toHaveProperty("instructions");
      expect(request.prompt_cache_key).toBe(options.sessionId);
    }
    expect(requests[0].input).toMatchObject([developer(SYSTEM_PROMPT), { role: "user" }]);
    expect(requests[1].input).toMatchObject([
      developer(SYSTEM_PROMPT), { role: "user" }, { role: "assistant" }, { role: "user" },
    ]);
  });

  it.each([
    ["gpt-6.1-sol", "https://chatgpt.com/backend-api"],
    ["gpt-6.2-sol", "https://chatgpt.com.gateway.invalid/backend-api/codex"],
    ["gpt-6.2-astra", "https://chatgpt.com/other"],
  ])("keeps the default payload for %s on %s", async (id, baseUrl) => {
    const { model, models } = codexFixture(id, baseUrl);
    const { fetch, requests } = captureSse();
    const result = await models.completeSimple(model, {
      systemPrompt: SYSTEM_PROMPT, messages: [firstQuestion],
    }, { fetch, transport: "sse" });
    expect(result.stopReason, result.errorMessage).toBe("stop");
    expect(requests).toMatchObject([{ instructions: SYSTEM_PROMPT, input: [{ role: "user" }] }]);
  });

  it("moves unmodified instructions from an async hook replacement without mutating it", async () => {
    const { model, models } = codexFixture("gpt-6.2-sol", "https://chatgpt.com/backend-api/codex/responses/");
    const { fetch, requests } = captureSse();
    let replacement: Record<string, unknown> | undefined;
    const result = await models.completeSimple(model, {
      systemPrompt: SYSTEM_PROMPT, messages: [firstQuestion],
    }, {
      fetch, transport: "sse", onPayload: async payload => {
        expect(payload).toHaveProperty("instructions", SYSTEM_PROMPT);
        replacement = { ...(payload as Record<string, unknown>), metadata: { test: "value" } };
        return replacement;
      },
    });
    expect(result.stopReason, result.errorMessage).toBe("stop");
    expect(replacement).toHaveProperty("instructions", SYSTEM_PROMPT);
    expect(replacement?.input).toMatchObject([{ role: "user" }]);
    expect(requests[0]).not.toHaveProperty("instructions");
    expect(requests).toMatchObject([{
      metadata: { test: "value" }, input: [developer(SYSTEM_PROMPT), { role: "user" }],
    }]);
  });

  it.each([
    { instructions: "Use this request-only instruction." },
    { model: "gpt-6.1-sol" },
  ])("preserves an in-place caller override of %j", async override => {
    const { model, models } = codexFixture("gpt-6.2-sol");
    const { fetch, requests } = captureSse();
    const result = await models.completeSimple(model, {
      systemPrompt: SYSTEM_PROMPT, messages: [firstQuestion],
    }, {
      fetch, transport: "sse", onPayload: payload => {
        Object.assign(payload as object, override);
      },
    });
    expect(result.stopReason, result.errorMessage).toBe("stop");
    expect(requests).toMatchObject([{ instructions: SYSTEM_PROMPT, ...override, input: [{ role: "user" }] }]);
  });

  it("keeps native tool declarations at the head and later system updates in place", async () => {
    const { model, models } = codexFixture("gpt-6.2-astra");
    const nativeToolModel = {
      ...model,
      compat: { ...model.compat, supportsAdditionalTools: true, supportsMidConvoSystemMessages: true },
    } as Model<"openai-codex-responses">;
    const { fetch, requests } = captureSse();
    const result = await models.completeSimple(nativeToolModel, {
      messages: [
        {
          role: "system", content: SYSTEM_PROMPT, timestamp: 0,
          toolsAdded: [{ name: "lookup", description: "Look up a record", parameters: Type.Object({}) }],
        },
        firstQuestion,
        { role: "system", content: "A later instruction.", timestamp: 2 },
      ],
    }, { fetch, transport: "sse" });
    expect(result.stopReason, result.errorMessage).toBe("stop");
    expect(requests[0]).not.toHaveProperty("instructions");
    expect(requests[0].input).toMatchObject([
      { type: "additional_tools", tools: [{ name: "lookup" }] },
      developer(SYSTEM_PROMPT), { role: "user" }, { role: "developer", content: "A later instruction." },
    ]);
  });

  it("sends only the WebSocket delta until the leading prompt changes", async () => {
    const { model, models } = codexFixture("gpt-6.2-sol");
    const sessionId = "codex-websocket-session";
    const { urls, requests } = captureWebSocket();
    try {
      const options = {
        sessionId, transport: "websocket-cached" as const,
        timeoutMs: 2000, websocketConnectTimeoutMs: 2000,
        fetch: async () => { throw new Error("Unexpected SSE fallback"); },
      };
      const first = await models.completeSimple(model, { systemPrompt: SYSTEM_PROMPT, messages: [firstQuestion] }, options);
      expect(first.stopReason, first.errorMessage).toBe("stop");
      const second = await models.completeSimple(model, {
        systemPrompt: SYSTEM_PROMPT, messages: [firstQuestion, first, secondQuestion],
      }, options);
      expect(second.stopReason, second.errorMessage).toBe("stop");
      const updated = "Updated project rules.";
      const third = await models.completeSimple(model, {
        systemPrompt: updated, messages: [firstQuestion, first, secondQuestion, second, thirdQuestion],
      }, options);
      expect(third.stopReason, third.errorMessage).toBe("stop");

      expect(urls).toEqual(["wss://chatgpt.com/backend-api/codex/responses"]);
      expect(requests).toHaveLength(3);
      for (const request of requests) {
        expect(request).not.toHaveProperty("instructions");
        expect(request.prompt_cache_key).toBe(sessionId);
      }
      expect(requests[0]).not.toHaveProperty("previous_response_id");
      expect(requests[0].input).toMatchObject([developer(SYSTEM_PROMPT), { role: "user" }]);
      expect(requests[1]).toMatchObject({ previous_response_id: "resp_fixture_1", input: [{ role: "user" }] });
      expect(requests[2]).not.toHaveProperty("previous_response_id");
      expect(requests[2].input).toMatchObject([
        developer(updated), { role: "user" }, { role: "assistant" }, { role: "user" }, { role: "assistant" }, { role: "user" },
      ]);
    } finally {
      closeOpenAICodexWebSocketSessions(sessionId);
      vi.unstubAllGlobals();
    }
  });
});
