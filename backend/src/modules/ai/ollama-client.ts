import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";

import { env } from "../../config/env.js";

function fetchWithTimeout(timeoutMs: number): typeof fetch {
  return async (url, options = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createChatLlm(): ChatOllama {
  return new ChatOllama({
    baseUrl: env.ollamaBaseUrl,
    model: env.ollamaModel,
    fetch: fetchWithTimeout(env.ollamaTimeoutMs),
  });
}

// Embedding é a única chamada ao Ollama no hot path do chat. Sem
// AbortController, um Ollama que trava carregando o modelo deixa
// `POST /api/chat` pendurado para sempre: o indicador de digitação nunca some
// e os sockets se acumulam até a API parar de aceitar conexão.
export function createEmbeddingsClient(): OllamaEmbeddings {
  return new OllamaEmbeddings({
    baseUrl: env.ollamaBaseUrl,
    model: env.ollamaEmbedModel,
    fetch: fetchWithTimeout(env.ollamaEmbedTimeoutMs),
  });
}
