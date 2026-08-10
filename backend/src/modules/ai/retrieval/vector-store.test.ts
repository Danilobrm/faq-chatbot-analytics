import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../config/db.js", () => ({
  query: vi.fn(),
}));

const db = await import("../../../config/db.js");
const { asTenantId } = await import("../../tenants/tenant.types.js");
const {
  deleteVariationsForFaq,
  insertVariation,
  insertVariationIfAbsent,
  searchVectors,
} = await import("./vector-store.js");

const query = db.query as unknown as ReturnType<typeof vi.fn>;
const TENANT = asTenantId(7);

beforeEach(() => {
  vi.resetAllMocks();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

function sqlOf(): string {
  return query.mock.calls[0]?.[0] as string;
}
function paramsOf(): unknown[] {
  return query.mock.calls[0]?.[1] as unknown[];
}

describe("searchVectors — hot path do chat", () => {
  it("filtra pelo tenant do FAQ e passa o id como parâmetro", async () => {
    await searchVectors(TENANT, [0.1, 0.2], "pt-BR", 5);

    expect(sqlOf()).toContain("f.tenant_id = $2");
    expect(paramsOf()).toEqual(["[0.1,0.2]", TENANT, "pt-BR", 5]);
  });

  it("mantém os filtros de publicação junto do de tenant", async () => {
    await searchVectors(TENANT, [0.1], "pt-BR");

    const sql = sqlOf();
    expect(sql).toContain("f.status = 'active'");
    expect(sql).toContain("t.status = 'approved'");
  });
});

describe("escritas de variação", () => {
  it("insertVariation só grava se o FAQ for do tenant", async () => {
    await insertVariation(TENANT, 42, "pt-BR", "texto", [0.1]);

    // Guard por EXISTS em vez de coluna: é o que mantém faq_variations sem
    // tenant_id e ainda assim impossível de contaminar de fora.
    expect(sqlOf()).toContain("EXISTS");
    expect(sqlOf()).toContain("f.tenant_id = $5");
    expect(paramsOf()).toEqual([42, "pt-BR", "texto", "[0.1]", TENANT]);
  });

  it("insertVariationIfAbsent combina guard de tenant com o de duplicata", async () => {
    await insertVariationIfAbsent(TENANT, 42, "pt-BR", "texto", [0.1]);

    const sql = sqlOf();
    expect(sql).toContain("f.tenant_id = $5");
    expect(sql).toContain("NOT EXISTS");
    expect(sql).toContain("lower(btrim(variation_text))");
  });

  it("insertVariationIfAbsent devolve false quando nada foi inserido", async () => {
    query.mockResolvedValue({ rows: [], rowCount: 0 });

    await expect(
      insertVariationIfAbsent(TENANT, 42, "pt-BR", "texto", [0.1]),
    ).resolves.toBe(false);
  });

  it.each([
    ["com idioma", "pt-BR"],
    ["sem idioma", undefined],
  ])("deleteVariationsForFaq %s escopa por tenant", async (_label, language) => {
    await deleteVariationsForFaq(TENANT, 42, language);

    expect(sqlOf()).toContain("f.tenant_id = $2");
    expect(paramsOf()?.[1]).toBe(TENANT);
  });
});
