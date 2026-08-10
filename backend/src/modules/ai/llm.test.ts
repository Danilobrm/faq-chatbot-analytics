import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./guardrails.js", () => ({
  shouldBlockMessage: vi.fn(() => false),
  classifyMessage: vi.fn(() => ({ kind: "faq_query" })),
}));

vi.mock("./retrieval/embeddings.js", () => ({
  embedQuery: vi.fn(),
}));

vi.mock("./retrieval/vector-store.js", () => ({
  searchVectors: vi.fn(),
}));

vi.mock("../interactions/interactions.repository.js", () => ({
  logInteraction: vi.fn(),
}));

vi.mock("../unanswered/unanswered.service.js", () => ({
  assignCluster: vi.fn(),
}));

vi.mock("../settings/settings.service.js", () => ({
  resolvePersonaTexts: vi.fn(),
}));

const guardrails = await import("./guardrails.js");
const embeddings = await import("./retrieval/embeddings.js");
const store = await import("./retrieval/vector-store.js");
const interactions = await import("../interactions/interactions.repository.js");
const unanswered = await import("../unanswered/unanswered.service.js");
const settings = await import("../settings/settings.service.js");
const { generateChatReply } = await import("./llm.js");

import { asTenantId } from "../tenants/tenant.types.js";

const TENANT = asTenantId(1);

const assignClusterMock = unanswered.assignCluster as ReturnType<typeof vi.fn>;
const personaMock = settings.resolvePersonaTexts as ReturnType<typeof vi.fn>;

const embedQueryMock = embeddings.embedQuery as ReturnType<typeof vi.fn>;
const searchVectorsMock = store.searchVectors as ReturnType<typeof vi.fn>;
const logMock = interactions.logInteraction as ReturnType<typeof vi.fn>;
const classifyMock = guardrails.classifyMessage as ReturnType<typeof vi.fn>;
const blockMock = guardrails.shouldBlockMessage as ReturnType<typeof vi.fn>;

function hit(faqId: number, similarity: number, answer = `answer-${faqId}`) {
  return {
    faqId,
    variationId: faqId * 10,
    variationText: `variation-${faqId}`,
    language: "pt-BR",
    question: `question-${faqId}?`,
    answer,
    similarity,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  blockMock.mockReturnValue(false);
  classifyMock.mockReturnValue({ kind: "faq_query" });
  embedQueryMock.mockResolvedValue({ input: "q", vector: [0.1, 0.2] });
  assignClusterMock.mockResolvedValue(null);
  personaMock.mockResolvedValue({
    greeting: "Oi! Eu sou Nina, a assistente de FAQ.",
    identity: "Eu sou Nina, a assistente de FAQ.",
    fallback: "Ainda não tenho essa resposta na base.",
    junk: "Não entendi. Reformule com mais detalhes.",
  });
});

describe("generateChatReply — high confidence", () => {
  it("returns the stored answer verbatim, no rewriting", async () => {
    searchVectorsMock.mockResolvedValue([
      hit(1, 0.9, "Resposta aprovada exata."),
      hit(2, 0.7),
    ]);

    const reply = await generateChatReply(TENANT, { message: "como rastrear?" });

    expect(reply.status).toBe("ok");
    expect(reply.matched).toBe(true);
    expect(reply.reply).toBe("Resposta aprovada exata.");
    expect(reply.provider).toBe("retrieval");
    expect(logMock).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        interactionType: "FAQ_ANSWERED",
        matchedFaqId: 1,
        wasAnswered: true,
      }),
    );
  });

  it("sends the query embedding with search_query semantics", async () => {
    searchVectorsMock.mockResolvedValue([hit(1, 0.9)]);

    await generateChatReply(TENANT, { message: "como rastrear?", language: "pt-BR" });

    expect(embedQueryMock).toHaveBeenCalledWith("como rastrear?");
    expect(searchVectorsMock).toHaveBeenCalledWith(TENANT, [0.1, 0.2], "pt-BR", 5);
  });

  it("dedupes sources by faqId", async () => {
    searchVectorsMock.mockResolvedValue([
      hit(1, 0.9),
      hit(1, 0.85),
      hit(2, 0.7),
    ]);

    const reply = await generateChatReply(TENANT, { message: "como rastrear?" });

    expect(reply.sources).toEqual([
      { faqId: 1, question: "question-1?", similarity: 0.9 },
      { faqId: 2, question: "question-2?", similarity: 0.7 },
    ]);
  });
});

describe("generateChatReply — resposta completa", () => {
  it("delivers the full answer verbatim", async () => {
    searchVectorsMock.mockResolvedValue([
      hit(1, 0.9, "Você tem 7 dias corridos. O produto precisa estar sem uso."),
    ]);

    const reply = await generateChatReply(TENANT, { message: "prazo devolução?" });

    expect(reply.reply).toBe(
      "Você tem 7 dias corridos. O produto precisa estar sem uso.",
    );
  });
});

describe("generateChatReply — low confidence", () => {
  it("returns fallback and logs UNANSWERED_BUSINESS below the threshold", async () => {
    searchVectorsMock.mockResolvedValue([hit(1, 0.7)]);

    const reply = await generateChatReply(TENANT, { message: "fora da base" });

    expect(reply.matched).toBe(false);
    expect(reply.sources).toBeUndefined();
    expect(logMock).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        interactionType: "UNANSWERED_BUSINESS",
        wasAnswered: false,
        similarityScore: 0.7,
      }),
    );
  });

  it("clusters the unanswered question with the vector already in hand", async () => {
    searchVectorsMock.mockResolvedValue([hit(1, 0.5)]);
    assignClusterMock.mockResolvedValue(42);

    await generateChatReply(TENANT, { message: "entregam em portugal?" });

    // Sem chamada extra de embedding: reusa o vetor da busca.
    expect(embedQueryMock).toHaveBeenCalledTimes(1);
    expect(assignClusterMock).toHaveBeenCalledWith(TENANT, {
      vector: [0.1, 0.2],
      language: "pt-BR",
      text: "entregam em portugal?",
    });
    expect(logMock).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({ clusterId: 42 }),
    );
  });

  it("still answers the user when clustering blows up", async () => {
    searchVectorsMock.mockResolvedValue([hit(1, 0.5)]);
    assignClusterMock.mockRejectedValue(new Error("pgvector down"));

    const reply = await generateChatReply(TENANT, { message: "qualquer" });

    expect(reply.status).toBe("ok");
    expect(reply.matched).toBe(false);
    expect(logMock).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        interactionType: "UNANSWERED_BUSINESS",
        clusterId: null,
      }),
    );
  });

  it("does not cluster an answered question", async () => {
    searchVectorsMock.mockResolvedValue([hit(1, 0.9)]);

    await generateChatReply(TENANT, { message: "como rastrear?" });

    expect(assignClusterMock).not.toHaveBeenCalled();
  });

  it("handles empty result set", async () => {
    searchVectorsMock.mockResolvedValue([]);

    const reply = await generateChatReply(TENANT, { message: "sem hits" });

    expect(reply.matched).toBe(false);
    expect(logMock).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        interactionType: "UNANSWERED_BUSINESS",
        similarityScore: null,
      }),
    );
  });
});

describe("generateChatReply — gates", () => {
  it("short-circuits greetings without retrieval, using the configured persona", async () => {
    classifyMock.mockReturnValue({ kind: "greeting", cannedReply: "Olá!" });

    const reply = await generateChatReply(TENANT, { message: "oi" });

    expect(reply.reply).toBe("Oi! Eu sou Nina, a assistente de FAQ.");
    expect(reply.provider).toBe("intent-gate");
    expect(embedQueryMock).not.toHaveBeenCalled();
    expect(logMock).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({ interactionType: "GREETING" }),
    );
  });

  it("answers junk with the persona junk text", async () => {
    classifyMock.mockReturnValue({ kind: "junk", reason: "blocklist" });

    const reply = await generateChatReply(TENANT, { message: "kkkk" });

    expect(reply.reply).toBe("Não entendi. Reformule com mais detalhes.");
    expect(reply.provider).toBe("intent-gate");
    expect(embedQueryMock).not.toHaveBeenCalled();
    expect(logMock).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({ interactionType: "OUT_OF_SCOPE" }),
    );
  });

  it("uses the persona fallback text below the answer threshold", async () => {
    searchVectorsMock.mockResolvedValue([hit(1, 0.5)]);

    const reply = await generateChatReply(TENANT, { message: "fora da base" });

    expect(reply.reply).toBe("Ainda não tenho essa resposta na base.");
  });

  it("answers identity questions from bot_settings, without retrieval", async () => {
    classifyMock.mockReturnValue({ kind: "identity", reason: "identity" });

    const reply = await generateChatReply(TENANT, { message: "qual seu nome?" });

    expect(reply.reply).toBe("Eu sou Nina, a assistente de FAQ.");
    expect(reply.provider).toBe("intent-gate");
    expect(reply.matched).toBe(false);
    expect(embedQueryMock).not.toHaveBeenCalled();
    expect(searchVectorsMock).not.toHaveBeenCalled();
    expect(logMock).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        interactionType: "IDENTITY",
        wasAnswered: true,
        matchedFaqId: null,
      }),
    );
  });

  it("keeps the approved FAQ text byte-for-byte, with no persona prefix", async () => {
    searchVectorsMock.mockResolvedValue([hit(1, 0.9, "Resposta aprovada.")]);

    const reply = await generateChatReply(TENANT, { message: "como rastrear?" });

    expect(reply.reply).toBe("Resposta aprovada.");
  });

  // Regressão: toda resposta abria com "Claro! " porque a persona `friendly`
  // prefixava o texto aprovado. A persona não participa mais da resposta de
  // FAQ — nem é lida nesse ramo.
  it("does not consult the persona on the answered branch", async () => {
    searchVectorsMock.mockResolvedValue([hit(1, 0.9, "Resposta aprovada.")]);

    const reply = await generateChatReply(TENANT, { message: "como rastrear?" });

    expect(reply.reply).toBe("Resposta aprovada.");
    expect(reply.reply.startsWith("Claro!")).toBe(false);
    expect(personaMock).not.toHaveBeenCalled();
  });

  it("repeats no opening across consecutive answered messages", async () => {
    searchVectorsMock
      .mockResolvedValueOnce([hit(1, 0.9, "Segunda a sexta, das 8h às 17h.")])
      .mockResolvedValueOnce([hit(2, 0.9, 'Rastreie em "Meus pedidos".')]);

    const first = await generateChatReply(TENANT, { message: "que horas abre?" });
    const second = await generateChatReply(TENANT, { message: "como rastrear?" });

    expect(first.reply).toBe("Segunda a sexta, das 8h às 17h.");
    expect(second.reply).toBe('Rastreie em "Meus pedidos".');
  });

  it("blocks invalid messages", async () => {
    blockMock.mockReturnValue(true);

    const reply = await generateChatReply(TENANT, { message: "" });

    expect(reply.status).toBe("blocked");
    expect(logMock).not.toHaveBeenCalled();
  });

  it("returns error status when retrieval fails", async () => {
    searchVectorsMock.mockRejectedValue(new Error("pg down"));

    const reply = await generateChatReply(TENANT, { message: "qualquer" });

    expect(reply.status).toBe("error");
  });

  // A bolha de chat de um visitante anônimo não pode carregar texto de driver
  // (host, porta, nome de coluna). O detalhe fica no log; o cliente recebe um
  // `code` para escolher a UX traduzida.
  it("does not leak the driver message into the reply", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    searchVectorsMock.mockRejectedValue(
      new Error("connect ECONNREFUSED 127.0.0.1:11434"),
    );

    const reply = await generateChatReply(TENANT, { message: "qualquer" });

    expect(reply.status).toBe("error");
    expect(reply.code).toBe("retrieval_unavailable");
    expect(reply.reply).not.toContain("ECONNREFUSED");
    expect(reply.reply).not.toContain("127.0.0.1");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

// A escrita analítica roda DEPOIS que a resposta já foi decidida — é
// bookkeeping. Falhar nela nunca pode apagar a resposta nem virar 500.
describe("generateChatReply — falha de analytics não degrada a resposta", () => {
  it("keeps the retrieved answer when logInteraction throws", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    searchVectorsMock.mockResolvedValue([hit(1, 0.95, "Resposta aprovada.")]);
    logMock.mockRejectedValue(
      new Error("value too long for type character varying(100)"),
    );

    const reply = await generateChatReply(TENANT, { message: "pergunta" });

    expect(reply.status).toBe("ok");
    expect(reply.reply).toBe("Resposta aprovada.");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("keeps the persona greeting when logInteraction throws", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    classifyMock.mockReturnValue({ kind: "greeting" });
    logMock.mockRejectedValue(new Error("pg read-only"));

    const reply = await generateChatReply(TENANT, { message: "oi" });

    expect(reply.status).toBe("ok");
    expect(reply.reply).toBe("Oi! Eu sou Nina, a assistente de FAQ.");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
