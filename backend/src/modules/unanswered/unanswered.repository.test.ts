import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/db.js", () => ({
  query: vi.fn(),
}));

const db = await import("../../config/db.js");
const { asTenantId } = await import("../tenants/tenant.types.js");
const {
  createCluster,
  findClusterQuestions,
  findNearestOpenCluster,
  findOpenClusters,
  resolveCluster,
  touchCluster,
} = await import("./unanswered.repository.js");

const query = db.query as unknown as ReturnType<typeof vi.fn>;
const TENANT = asTenantId(7);

beforeEach(() => {
  vi.resetAllMocks();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

const sql = (i = 0) => query.mock.calls[i]?.[0] as string;
const params = (i = 0) => query.mock.calls[i]?.[1] as unknown[];

describe("CRUD de cluster escopado por tenant", () => {
  it("findNearestOpenCluster filtra por tenant antes do vizinho mais próximo", async () => {
    await findNearestOpenCluster(TENANT, [0.1], "pt-BR", 0.85);

    expect(sql()).toContain("c.tenant_id = $2");
    expect(params()).toEqual(["[0.1]", TENANT, "pt-BR"]);
  });

  it("createCluster grava o tenant dono", async () => {
    query.mockResolvedValue({ rows: [{ id: 5 }] });

    await expect(createCluster(TENANT, "pt-BR", "texto", [0.1])).resolves.toBe(5);

    expect(sql()).toContain("tenant_id");
    expect(params()?.[0]).toBe(TENANT);
  });

  it("touchCluster não incrementa cluster de outro tenant", async () => {
    await touchCluster(TENANT, 3);

    expect(sql()).toContain("tenant_id = $2");
    expect(params()).toEqual([3, TENANT]);
  });

  it("findOpenClusters escopa e mantém o filtro opcional de idioma", async () => {
    await findOpenClusters(TENANT, "pt-BR");

    expect(sql()).toContain("tenant_id = $1");
    expect(sql()).toContain("$2::text IS NULL OR language = $2");
    expect(params()).toEqual([TENANT, "pt-BR"]);
  });

  it("findClusterQuestions escopa por tenant", async () => {
    await findClusterQuestions(TENANT, 3, 5);

    expect(sql()).toContain("tenant_id = $3");
    expect(params()).toEqual([3, 5, TENANT]);
  });
});

describe("resolveCluster", () => {
  it("escopa AMBOS os UPDATEs", async () => {
    query.mockResolvedValue({ rowCount: 4 });

    await expect(resolveCluster(TENANT, 3, 42)).resolves.toBe(4);

    // Deixar o segundo sem escopo fecharia as interações de um cluster
    // homônimo em outro tenant.
    expect(sql(0)).toContain("UPDATE unanswered_clusters");
    expect(sql(0)).toContain("tenant_id = $3");
    expect(sql(1)).toContain("UPDATE interactions");
    expect(sql(1)).toContain("tenant_id = $3");
    expect(params(0)).toEqual([3, 42, TENANT]);
    expect(params(1)).toEqual([3, 42, TENANT]);
  });
});
