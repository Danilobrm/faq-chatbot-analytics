import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./unanswered.repository.js", () => ({
  createCluster: vi.fn(),
  findClusterQuestions: vi.fn(),
  findNearestOpenCluster: vi.fn(),
  findOpenClusters: vi.fn(),
  resolveCluster: vi.fn(),
  touchCluster: vi.fn(),
}));

vi.mock("../ai/retrieval/embeddings.js", () => ({
  embedDocument: vi.fn(),
}));

vi.mock("../ai/retrieval/vector-store.js", () => ({
  insertVariationIfAbsent: vi.fn(),
  searchVectors: vi.fn(),
}));

const repo = await import("./unanswered.repository.js");
const embeddings = await import("../ai/retrieval/embeddings.js");
const store = await import("../ai/retrieval/vector-store.js");
const { ANSWER_THRESHOLD, CLUSTER_THRESHOLD } = await import(
  "../ai/retrieval/thresholds.js"
);
const { assignCluster, reconcileClusters, MAX_PROMOTED_VARIATIONS } =
  await import("./unanswered.service.js");

import { asTenantId } from "../tenants/tenant.types.js";

const TENANT = asTenantId(1);

const findNearestMock = repo.findNearestOpenCluster as ReturnType<typeof vi.fn>;
const createClusterMock = repo.createCluster as ReturnType<typeof vi.fn>;
const touchClusterMock = repo.touchCluster as ReturnType<typeof vi.fn>;
const findOpenClustersMock = repo.findOpenClusters as ReturnType<typeof vi.fn>;
const findClusterQuestionsMock = repo.findClusterQuestions as ReturnType<
  typeof vi.fn
>;
const resolveClusterMock = repo.resolveCluster as ReturnType<typeof vi.fn>;
const searchVectorsMock = store.searchVectors as ReturnType<typeof vi.fn>;
const insertVariationMock = store.insertVariationIfAbsent as ReturnType<
  typeof vi.fn
>;
const embedDocumentMock = embeddings.embedDocument as ReturnType<typeof vi.fn>;

function faqHit(faqId: number, similarity: number) {
  return {
    faqId,
    variationId: faqId * 10,
    variationText: "v",
    language: "pt-BR",
    question: "Q?",
    answer: "A",
    similarity,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("assignCluster", () => {
  it("attaches to the nearest open cluster above the threshold", async () => {
    findNearestMock.mockResolvedValue({
      id: 4,
      representativeText: "Entregam em Portugal?",
      similarity: 0.91,
    });

    const clusterId = await assignCluster(TENANT, {
      vector: [0.1, 0.2],
      language: "pt-BR",
      text: "Fazem entrega pra Portugal?",
    });

    expect(clusterId).toBe(4);
    expect(touchClusterMock).toHaveBeenCalledWith(TENANT, 4);
    expect(createClusterMock).not.toHaveBeenCalled();
  });

  it("queries with the stricter clustering threshold, not the answer one", async () => {
    findNearestMock.mockResolvedValue(null);
    createClusterMock.mockResolvedValue(9);

    await assignCluster(TENANT, { vector: [0.1], language: "pt-BR", text: "nova?" });

    expect(findNearestMock).toHaveBeenCalledWith(
      TENANT,
      [0.1],
      "pt-BR",
      CLUSTER_THRESHOLD,
    );
    expect(CLUSTER_THRESHOLD).toBeGreaterThan(ANSWER_THRESHOLD);
  });

  it("creates a new cluster when nothing is close enough", async () => {
    findNearestMock.mockResolvedValue(null);
    createClusterMock.mockResolvedValue(12);

    const clusterId = await assignCluster(TENANT, {
      vector: [0.3],
      language: "pt-BR",
      text: "  Existe programa de fidelidade?  ",
    });

    expect(clusterId).toBe(12);
    expect(createClusterMock).toHaveBeenCalledWith(
      TENANT,
      "pt-BR",
      "Existe programa de fidelidade?",
      [0.3],
    );
    expect(touchClusterMock).not.toHaveBeenCalled();
  });

  it("skips clustering when the embedding is empty", async () => {
    const clusterId = await assignCluster(TENANT, {
      vector: [],
      language: "pt-BR",
      text: "qualquer",
    });

    expect(clusterId).toBeNull();
    expect(findNearestMock).not.toHaveBeenCalled();
  });

  it("skips clustering for a blank question", async () => {
    const clusterId = await assignCluster(TENANT, {
      vector: [0.1],
      language: "pt-BR",
      text: "   ",
    });

    expect(clusterId).toBeNull();
    expect(createClusterMock).not.toHaveBeenCalled();
  });
});

describe("reconcileClusters", () => {
  const cluster = {
    id: 3,
    language: "pt-BR",
    representativeText: "Entregam em Portugal?",
    embedding: [0.1, 0.2],
  };

  it("resolves a cluster the base now answers and promotes its questions", async () => {
    findOpenClustersMock.mockResolvedValue([cluster]);
    searchVectorsMock.mockResolvedValue([faqHit(7, 0.88)]);
    findClusterQuestionsMock.mockResolvedValue([
      "Entregam em Portugal?",
      "Fazem entrega pra Portugal?",
    ]);
    embedDocumentMock.mockResolvedValue({ vector: [0.5] });
    insertVariationMock.mockResolvedValue(true);
    resolveClusterMock.mockResolvedValue(6);

    const result = await reconcileClusters(TENANT, "pt-BR");

    expect(resolveClusterMock).toHaveBeenCalledWith(TENANT, 3, 7);
    expect(insertVariationMock).toHaveBeenCalledWith(
      TENANT,
      7,
      "pt-BR",
      "Fazem entrega pra Portugal?",
      [0.5],
    );
    expect(result.resolvedInteractions).toBe(6);
    expect(result.promotedVariations).toBe(2);
    expect(result.resolved[0]).toMatchObject({ clusterId: 3, faqId: 7 });
  });

  it("uses the same threshold the chat uses — below it, nothing closes", async () => {
    findOpenClustersMock.mockResolvedValue([cluster]);
    searchVectorsMock.mockResolvedValue([
      faqHit(7, ANSWER_THRESHOLD - 0.01),
    ]);

    const result = await reconcileClusters(TENANT);

    expect(resolveClusterMock).not.toHaveBeenCalled();
    expect(insertVariationMock).not.toHaveBeenCalled();
    expect(result.resolved).toEqual([]);
    expect(result.clustersChecked).toBe(1);
  });

  it("closes exactly at the answer threshold", async () => {
    findOpenClustersMock.mockResolvedValue([cluster]);
    searchVectorsMock.mockResolvedValue([faqHit(7, ANSWER_THRESHOLD)]);
    findClusterQuestionsMock.mockResolvedValue([]);
    resolveClusterMock.mockResolvedValue(2);

    const result = await reconcileClusters(TENANT);

    expect(resolveClusterMock).toHaveBeenCalledWith(TENANT, 3, 7);
    expect(result.resolvedInteractions).toBe(2);
  });

  it("does nothing when retrieval returns no hit at all", async () => {
    findOpenClustersMock.mockResolvedValue([cluster]);
    searchVectorsMock.mockResolvedValue([]);

    const result = await reconcileClusters(TENANT);

    expect(resolveClusterMock).not.toHaveBeenCalled();
    expect(result.resolved).toEqual([]);
  });

  it("caps how many real questions get promoted per cluster", async () => {
    findOpenClustersMock.mockResolvedValue([cluster]);
    searchVectorsMock.mockResolvedValue([faqHit(7, 0.9)]);
    findClusterQuestionsMock.mockResolvedValue([]);
    resolveClusterMock.mockResolvedValue(0);

    await reconcileClusters(TENANT);

    expect(findClusterQuestionsMock).toHaveBeenCalledWith(
      TENANT,
      3,
      MAX_PROMOTED_VARIATIONS,
    );
  });

  it("does not count a question that was already indexed", async () => {
    findOpenClustersMock.mockResolvedValue([cluster]);
    searchVectorsMock.mockResolvedValue([faqHit(7, 0.9)]);
    findClusterQuestionsMock.mockResolvedValue(["já existe?"]);
    embedDocumentMock.mockResolvedValue({ vector: [0.5] });
    insertVariationMock.mockResolvedValue(false);
    resolveClusterMock.mockResolvedValue(1);

    const result = await reconcileClusters(TENANT);

    expect(result.promotedVariations).toBe(0);
    expect(result.resolvedInteractions).toBe(1);
  });

  it("skips promotion when the embedding comes back empty", async () => {
    findOpenClustersMock.mockResolvedValue([cluster]);
    searchVectorsMock.mockResolvedValue([faqHit(7, 0.9)]);
    findClusterQuestionsMock.mockResolvedValue(["pergunta?"]);
    embedDocumentMock.mockResolvedValue({ vector: [] });
    resolveClusterMock.mockResolvedValue(1);

    const result = await reconcileClusters(TENANT);

    expect(insertVariationMock).not.toHaveBeenCalled();
    expect(result.promotedVariations).toBe(0);
  });

  it("ignores clusters stored without an embedding", async () => {
    findOpenClustersMock.mockResolvedValue([{ ...cluster, embedding: [] }]);

    const result = await reconcileClusters(TENANT);

    expect(searchVectorsMock).not.toHaveBeenCalled();
    expect(result.resolved).toEqual([]);
  });

  it("aggregates across several clusters", async () => {
    findOpenClustersMock.mockResolvedValue([
      cluster,
      { ...cluster, id: 4 },
    ]);
    searchVectorsMock.mockResolvedValue([faqHit(7, 0.9)]);
    findClusterQuestionsMock.mockResolvedValue(["q?"]);
    embedDocumentMock.mockResolvedValue({ vector: [0.5] });
    insertVariationMock.mockResolvedValue(true);
    resolveClusterMock.mockResolvedValue(3);

    const result = await reconcileClusters(TENANT);

    expect(result.clustersChecked).toBe(2);
    expect(result.resolvedInteractions).toBe(6);
    expect(result.promotedVariations).toBe(2);
  });
});
