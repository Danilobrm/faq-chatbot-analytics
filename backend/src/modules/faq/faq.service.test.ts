import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./faq.repository.js", () => ({
  findFaqs: vi.fn(),
  saveFaq: vi.fn(),
  deleteFaq: vi.fn(),
}));

vi.mock("../ai/retrieval/embeddings.js", () => ({
  embedDocument: vi.fn(),
}));

vi.mock("../ai/retrieval/vector-store.js", () => ({
  deleteVariationsForFaq: vi.fn(),
  insertVariation: vi.fn(),
}));

const repo = await import("./faq.repository.js");
const embeddings = await import("../ai/retrieval/embeddings.js");
const store = await import("../ai/retrieval/vector-store.js");
const { createFaq, listFaqs, indexFaq } = await import("./faq.service.js");

import { asTenantId } from "../tenants/tenant.types.js";

const TENANT = asTenantId(1);

beforeEach(() => {
  vi.resetAllMocks();
});

describe("listFaqs", () => {
  it("delegates to repository", async () => {
    (repo.findFaqs as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 1 },
    ]);
    const result = await listFaqs(TENANT, "en");
    expect(repo.findFaqs).toHaveBeenCalledWith(TENANT, "en");
    expect(result).toEqual([{ id: 1 }]);
  });
});

describe("createFaq", () => {
  it("rejects missing question or answer with InvalidInputError", async () => {
    await expect(createFaq(TENANT, { answer: "a" })).rejects.toMatchObject({
      name: "InvalidInputError",
      code: "question_required",
      field: "question",
    });
    await expect(createFaq(TENANT, { question: "q" })).rejects.toMatchObject({
      name: "InvalidInputError",
      code: "answer_required",
      field: "answer",
    });
  });

  it("saves faq and indexes variations", async () => {
    (repo.saveFaq as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 42,
      question: "Q?",
      answer: "A",
      language: "pt-BR",
    });
    (embeddings.embedDocument as ReturnType<typeof vi.fn>).mockResolvedValue(
      { vector: [0.1, 0.2] },
    );

    const faq = await createFaq(TENANT, {
      question: "Q?",
      answer: "A",
      variations: ["Q1?", "Q2?"],
    });

    expect(faq.id).toBe(42);
    expect(repo.saveFaq).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        question: "Q?",
        answer: "A",
        canonicalLanguage: "pt-BR",
      }),
    );
    // question + 2 variations = 3 embeddings
    expect(embeddings.embedDocument).toHaveBeenCalledTimes(3);
    expect(store.insertVariation).toHaveBeenCalledTimes(3);
  });

  // A FAQ nasce publicada; se o embedding falhasse depois do INSERT ela ficaria
  // visível no menu de sugestões e inalcançável pelo retrieval.
  it("does not write the faq when embedding fails", async () => {
    (embeddings.embedDocument as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("ollama down"),
    );

    await expect(
      createFaq(TENANT, { question: "Q?", answer: "A" }),
    ).rejects.toThrow("ollama down");

    expect(repo.saveFaq).not.toHaveBeenCalled();
    expect(store.insertVariation).not.toHaveBeenCalled();
  });

  it("removes the faq when indexing fails after the insert", async () => {
    (repo.saveFaq as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 9,
      question: "Q?",
      answer: "A",
      language: "pt-BR",
    });
    (embeddings.embedDocument as ReturnType<typeof vi.fn>).mockResolvedValue({
      vector: [0.1],
    });
    (store.insertVariation as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("insert failed"),
    );

    await expect(
      createFaq(TENANT, { question: "Q?", answer: "A" }),
    ).rejects.toThrow("insert failed");

    expect(repo.deleteFaq).toHaveBeenCalledWith(TENANT, 9);
  });

  it("skips empty variations after trim", async () => {
    (repo.saveFaq as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 1,
      question: "Q?",
      answer: "A",
      language: "pt-BR",
    });
    (embeddings.embedDocument as ReturnType<typeof vi.fn>).mockResolvedValue(
      { vector: [0.1] },
    );

    await createFaq(TENANT, {
      question: "Q?",
      answer: "A",
      variations: ["", "   ", "V?"],
    });

    // question + "V?" = 2, empty strings filtered out
    expect(store.insertVariation).toHaveBeenCalledTimes(2);
  });
});

describe("indexFaq", () => {
  // Ordem embed → delete → insert: um Ollama fora do ar não pode apagar as
  // variações que ainda respondem.
  it("keeps existing variations when embedding fails", async () => {
    (embeddings.embedDocument as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("ollama down"),
    );

    await expect(indexFaq(TENANT, 7, "pt-BR", "Q?", [])).rejects.toThrow(
      "ollama down",
    );

    expect(store.deleteVariationsForFaq).not.toHaveBeenCalled();
  });

  it("skips insert when embedding returns empty vector", async () => {
    (embeddings.embedDocument as ReturnType<typeof vi.fn>).mockResolvedValue(
      { vector: [] },
    );

    await indexFaq(TENANT, 7, "pt-BR", "Q?", []);

    expect(store.deleteVariationsForFaq).toHaveBeenCalledWith(TENANT, 7, "pt-BR");
    expect(store.insertVariation).not.toHaveBeenCalled();
  });
});
