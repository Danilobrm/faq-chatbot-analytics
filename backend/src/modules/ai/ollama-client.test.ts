import { describe, expect, it, vi } from "vitest";

const chatCtor = vi.fn();
const embeddingsCtor = vi.fn();

vi.mock("@langchain/ollama", () => ({
  ChatOllama: class {
    constructor(config: unknown) {
      chatCtor(config);
    }
  },
  OllamaEmbeddings: class {
    constructor(config: unknown) {
      embeddingsCtor(config);
    }
  },
}));

const { createChatLlm, createEmbeddingsClient } = await import(
  "./ollama-client.js"
);

// Embedding é a única chamada ao Ollama no hot path do chat: sem
// AbortController um Ollama travado deixa `POST /api/chat` pendurado para
// sempre e os sockets se acumulam até a API parar de aceitar conexão.
describe("createEmbeddingsClient", () => {
  it("installs a fetch with timeout, like the chat client", () => {
    createEmbeddingsClient();

    const config = embeddingsCtor.mock.calls[0]?.[0] as { fetch?: unknown };
    expect(typeof config.fetch).toBe("function");
  });

  it("aborts the request once the timeout elapses", async () => {
    vi.useFakeTimers();
    createEmbeddingsClient();
    const config = embeddingsCtor.mock.calls.at(-1)?.[0] as {
      fetch: typeof fetch;
    };

    let seenSignal: AbortSignal | undefined;
    const nativeFetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((_url, options) => {
        seenSignal = (options as RequestInit).signal ?? undefined;
        return new Promise(() => {}) as Promise<Response>;
      });

    void config.fetch("http://ollama:11434/api/embeddings");
    await Promise.resolve();

    expect(seenSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(seenSignal?.aborted).toBe(true);

    nativeFetch.mockRestore();
    vi.useRealTimers();
  });
});

describe("createChatLlm", () => {
  it("keeps its own timeout", () => {
    createChatLlm();

    const config = chatCtor.mock.calls[0]?.[0] as { fetch?: unknown };
    expect(typeof config.fetch).toBe("function");
  });
});
