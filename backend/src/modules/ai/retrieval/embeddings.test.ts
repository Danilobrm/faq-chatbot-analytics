import { beforeEach, describe, expect, it, vi } from "vitest";

const embedQueryMock = vi.fn();

vi.mock("../ollama-client.js", () => ({
  createEmbeddingsClient: vi.fn(() => ({ embedQuery: embedQueryMock })),
}));

const { embedQuery, embedDocument } = await import("./embeddings.js");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("embedQuery", () => {
  it("prefixes input with search_query:", async () => {
    embedQueryMock.mockResolvedValue([0.1, 0.2]);

    const result = await embedQuery("como rastrear meu pedido?");

    expect(embedQueryMock).toHaveBeenCalledWith(
      "search_query: como rastrear meu pedido?",
    );
    expect(result).toEqual({
      input: "como rastrear meu pedido?",
      vector: [0.1, 0.2],
    });
  });
});

describe("embedDocument", () => {
  it("prefixes input with search_document:", async () => {
    embedQueryMock.mockResolvedValue([0.3]);

    const result = await embedDocument("Como rastrear meu pedido?");

    expect(embedQueryMock).toHaveBeenCalledWith(
      "search_document: Como rastrear meu pedido?",
    );
    expect(result.input).toBe("Como rastrear meu pedido?");
  });
});
