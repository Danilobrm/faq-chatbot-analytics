import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../ai/ollama-client.js", () => ({
  createChatLlm: vi.fn(),
}));

vi.mock("./curator.repository.js", () => ({
  findPendingQuestions: vi.fn(),
}));

vi.mock("../faq/faq.service.js", async () => {
  const actual = await vi.importActual<
    typeof import("../faq/faq.service.js")
  >("../faq/faq.service.js");
  return { ...actual, createFaq: vi.fn() };
});

vi.mock("../faq/faq.repository.js", () => ({
  findApprovedTranslation: vi.fn(),
}));

vi.mock("../interactions/interactions.repository.js", () => ({
  markAnsweredByTexts: vi.fn(),
}));

vi.mock("../unanswered/unanswered.service.js", () => ({
  reconcileClusters: vi.fn(),
}));

vi.mock("../ai/retrieval/embeddings.js", () => ({
  embedQuery: vi.fn(),
  embedDocument: vi.fn(),
}));

vi.mock("../ai/retrieval/vector-store.js", () => ({
  insertVariation: vi.fn(),
  searchVectors: vi.fn(),
  deleteVariationsForFaq: vi.fn(),
}));

const ollama = await import("../ai/ollama-client.js");
const faqService = await import("../faq/faq.service.js");
const faqRepo = await import("../faq/faq.repository.js");
const interactions = await import("../interactions/interactions.repository.js");
const embeddings = await import("../ai/retrieval/embeddings.js");
const store = await import("../ai/retrieval/vector-store.js");
const unanswered = await import("../unanswered/unanswered.service.js");
const {
  DraftRejectedError,
  approveDraft,
  draftFaq,
  generateVariations,
  linkQuestionToFaq,
} = await import("./curator.service.js");

import { asTenantId } from "../tenants/tenant.types.js";

const TENANT = asTenantId(1);

const embedQueryMock = embeddings.embedQuery as ReturnType<typeof vi.fn>;
const embedDocumentMock = embeddings.embedDocument as ReturnType<typeof vi.fn>;
const searchVectorsMock = store.searchVectors as ReturnType<typeof vi.fn>;
const findTranslationMock = faqRepo.findApprovedTranslation as ReturnType<
  typeof vi.fn
>;

function mockLlmOnce(content: string): void {
  (ollama.createChatLlm as ReturnType<typeof vi.fn>).mockReturnValue({
    invoke: vi.fn().mockResolvedValue({ content }),
  });
}

const reconcileMock = unanswered.reconcileClusters as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetAllMocks();
  // Draft aceito dispara a checagem de duplicata — sem hits por padrão.
  embedQueryMock.mockResolvedValue({ vector: [0.1, 0.2] });
  searchVectorsMock.mockResolvedValue([]);
  reconcileMock.mockResolvedValue({
    clustersChecked: 1,
    resolved: [],
    resolvedInteractions: 4,
    promotedVariations: 3,
  });
});

describe("draftFaq — gate rejections (never call LLM)", () => {
  it("rejects greeting question with typed error", async () => {
    await expect(
      draftFaq(TENANT, { question: "oi", rawAnswer: "resposta válida" }),
    ).rejects.toMatchObject({
      name: "DraftRejectedError",
      code: "question_is_greeting",
    });
    expect(ollama.createChatLlm).not.toHaveBeenCalled();
  });

  it("rejects when question or rawAnswer is empty", async () => {
    await expect(draftFaq(TENANT, { question: "", rawAnswer: "a" })).rejects.toThrow();
    await expect(draftFaq(TENANT, { question: "q", rawAnswer: "" })).rejects.toThrow();
  });
});

describe("draftFaq — LLM response parsing", () => {
  it("throws llm_invalid_json when LLM returns non-JSON", async () => {
    mockLlmOnce("sem json aqui");
    await expect(
      draftFaq(TENANT, {
        question: "Como troco senha?",
        rawAnswer: "acesse config",
      }),
    ).rejects.toMatchObject({
      name: "DraftRejectedError",
      code: "llm_invalid_json",
    });
  });

  it("throws llm_rejected when LLM returns reject:true", async () => {
    mockLlmOnce(JSON.stringify({ reject: true, reason: "não é FAQ" }));
    await expect(
      draftFaq(TENANT, {
        question: "Como troco senha?",
        rawAnswer: "acesse config",
      }),
    ).rejects.toMatchObject({
      name: "DraftRejectedError",
      code: "llm_rejected",
      reason: "não é FAQ",
    });
  });

  it("accepts a grounded draft", async () => {
    mockLlmOnce(
      JSON.stringify({
        question: "Como troco minha senha?",
        answer: "Acesse Configurações e clique em Alterar senha.",
        variations: [
          "Onde reseto minha senha?",
          "Qual o caminho para trocar a senha?",
          "Como faço para mudar de senha?",
        ],
      }),
    );

    const draft = await draftFaq(TENANT, {
      question: "Como troco minha senha?",
      rawAnswer: "Acesse Configurações e clique em Alterar senha",
    });

    expect(draft.question).toContain("senha");
    expect(draft.answer).toContain("Alterar senha");
    expect(draft.language).toBe("pt-BR");
    expect(draft.similar).toEqual([]);
  });

  it("flags similar existing FAQs above the duplicate threshold", async () => {
    mockLlmOnce(
      JSON.stringify({
        question: "Como troco minha senha?",
        answer: "Acesse Configurações e clique em Alterar senha.",
        variations: [],
      }),
    );
    searchVectorsMock.mockResolvedValue([
      {
        faqId: 3,
        variationId: 30,
        variationText: "v",
        language: "pt-BR",
        question: "Como altero a senha?",
        answer: "A",
        similarity: 0.9,
      },
      {
        faqId: 3,
        variationId: 31,
        variationText: "v2",
        language: "pt-BR",
        question: "Como altero a senha?",
        answer: "A",
        similarity: 0.88,
      },
      {
        faqId: 4,
        variationId: 40,
        variationText: "v3",
        language: "pt-BR",
        question: "Outra?",
        answer: "B",
        similarity: 0.5,
      },
    ]);

    const draft = await draftFaq(TENANT, {
      question: "Como troco minha senha?",
      rawAnswer: "Acesse Configurações e clique em Alterar senha",
    });

    // dedupe por faqId + corte no threshold 0.85
    expect(draft.similar).toEqual([
      { faqId: 3, question: "Como altero a senha?", similarity: 0.9 },
    ]);
  });

  it("throws answer_hallucinated when required URL is dropped", async () => {
    mockLlmOnce(
      JSON.stringify({
        question: "Onde vejo os termos?",
        answer: "Acesse a área de ajuda no menu principal.",
        variations: ["?", "?", "?"],
      }),
    );
    await expect(
      draftFaq(TENANT, {
        question: "Onde vejo os termos?",
        rawAnswer: "veja em https://example.com/termos",
      }),
    ).rejects.toMatchObject({
      name: "DraftRejectedError",
      code: "answer_hallucinated",
    });
  });
});

describe("draftFaq — avisos editoriais", () => {
  it("surfaces answer_multi_topic without rejecting the draft", async () => {
    mockLlmOnce(
      JSON.stringify({
        question: "Como rastrear ou cancelar meu pedido?",
        answer:
          "Quer rastrear? Acesse Meus pedidos. Quer cancelar? Fale com o suporte.",
        variations: [],
      }),
    );

    const draft = await draftFaq(TENANT, {
      question: "Como rastrear ou cancelar meu pedido?",
      rawAnswer:
        "quer rastrear acesse meus pedidos quer cancelar fale com o suporte",
    });

    expect(draft.warnings).toContain("answer_multi_topic");
  });

  it("returns no warnings for a clean single-topic answer", async () => {
    mockLlmOnce(
      JSON.stringify({
        question: "Aceitam Pix?",
        answer: "Aceitamos Pix e boleto.",
        variations: [],
      }),
    );

    const draft = await draftFaq(TENANT, {
      question: "Aceitam Pix?",
      rawAnswer: "aceitamos pix e boleto",
    });

    expect(draft.warnings).toEqual([]);
  });
});

describe("generateVariations", () => {
  it("returns parsed sanitized paraphrases", async () => {
    mockLlmOnce(
      JSON.stringify([
        "Como faço para trocar minha senha?",
        "Onde reseto a senha?",
        "Qual o caminho para mudar senha?",
      ]),
    );

    const result = await generateVariations({
      question: "Como troco minha senha?",
      answer: "Acesse Configurações.",
    });

    expect(result.length).toBeGreaterThan(0);
    for (const v of result) {
      expect(v.endsWith("?")).toBe(true);
    }
  });

  it("throws when question is missing", async () => {
    await expect(generateVariations({ question: "" })).rejects.toThrow();
  });

  it("throws llm_invalid_json when response is not an array", async () => {
    mockLlmOnce(JSON.stringify({ nope: true }));
    await expect(
      generateVariations({ question: "Como troco senha?" }),
    ).rejects.toMatchObject({
      name: "DraftRejectedError",
      code: "llm_invalid_json",
    });
  });
});

describe("approveDraft", () => {
  it("creates faq and resolves matching pending interactions", async () => {
    (faqService.createFaq as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 7,
      question: "Q?",
      answer: "A",
      language: "pt-BR",
    });
    (
      interactions.markAnsweredByTexts as ReturnType<typeof vi.fn>
    ).mockResolvedValue(3);

    const result = await approveDraft(TENANT, {
      question: "Q?",
      answer: "A",
      variations: ["Q1?"],
      originalQuestion: "user asked this?",
    });

    expect(result.faq.id).toBe(7);
    // 3 por texto exato + 4 fechados pela reconciliação semântica
    expect(result.resolvedInteractions).toBe(7);
    expect(result.promotedVariations).toBe(3);
    expect(faqService.createFaq).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        status: "active",
        canonicalLanguage: "pt-BR",
      }),
    );
    expect(interactions.markAnsweredByTexts).toHaveBeenCalledWith(
      TENANT,
      expect.arrayContaining(["user asked this?", "Q?", "Q1?"]),
      7,
    );
  });
});

describe("linkQuestionToFaq", () => {
  it("indexes the real user question as variation and resolves the queue", async () => {
    findTranslationMock.mockResolvedValue({
      faqId: 5,
      language: "pt-BR",
      question: "Aceitam Pix?",
      answer: "Sim.",
    });
    embedDocumentMock.mockResolvedValue({ vector: [0.5, 0.6] });
    (
      interactions.markAnsweredByTexts as ReturnType<typeof vi.fn>
    ).mockResolvedValue(2);

    const result = await linkQuestionToFaq(TENANT, {
      question: "posso pagar no pix?",
      faqId: 5,
    });

    expect(embedDocumentMock).toHaveBeenCalledWith("posso pagar no pix?");
    expect(store.insertVariation).toHaveBeenCalledWith(
      TENANT,
      5,
      "pt-BR",
      "posso pagar no pix?",
      [0.5, 0.6],
    );
    expect(interactions.markAnsweredByTexts).toHaveBeenCalledWith(
      TENANT,
      ["posso pagar no pix?"],
      5,
    );
    expect(result).toEqual({
      faqId: 5,
      question: "Aceitam Pix?",
      variation: "posso pagar no pix?",
      // 2 por texto exato + 4 vindos da reconciliação semântica
      resolvedInteractions: 6,
      promotedVariations: 3,
    });
  });

  it("throws FaqNotFoundError when target FAQ has no approved translation", async () => {
    findTranslationMock.mockResolvedValue(null);

    await expect(
      linkQuestionToFaq(TENANT, { question: "alguma?", faqId: 99 }),
    ).rejects.toMatchObject({ name: "FaqNotFoundError" });
    expect(store.insertVariation).not.toHaveBeenCalled();
  });

  // Erro tipado, não `Error` cru: input inválido do cliente tem que virar 422
  // com `code`, não 500 com texto pt-BR congelado no serviço.
  it("rejects missing question or faqId with InvalidInputError", async () => {
    await expect(
      linkQuestionToFaq(TENANT, { faqId: 1 }),
    ).rejects.toMatchObject({
      name: "InvalidInputError",
      code: "question_required",
      field: "question",
    });
    await expect(
      linkQuestionToFaq(TENANT, { question: "q?" }),
    ).rejects.toMatchObject({
      name: "InvalidInputError",
      code: "faq_id_required",
      field: "faqId",
    });
  });
});

describe("DraftRejectedError shape", () => {
  it("preserves code + reason", () => {
    const err = new DraftRejectedError("no_content", "vazio");
    expect(err.code).toBe("no_content");
    expect(err.reason).toBe("vazio");
    expect(err.message).toContain("no_content");
  });
});
