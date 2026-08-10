import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/db.js", () => ({
  query: vi.fn(),
}));

const db = await import("../../config/db.js");
const { asTenantId } = await import("../tenants/tenant.types.js");
const { findPendingQuestions } = await import("./curator.repository.js");

const query = db.query as unknown as ReturnType<typeof vi.fn>;
const TENANT = asTenantId(7);

beforeEach(() => {
  vi.resetAllMocks();
  query.mockResolvedValue({ rows: [] });
});

describe("findPendingQuestions", () => {
  it("filtra por tenant nas DUAS CTEs", async () => {
    await findPendingQuestions(TENANT, 20);

    const sql = query.mock.calls[0]?.[0] as string;
    const clusterCte = sql.slice(
      sql.indexOf("cluster_rows AS"),
      sql.indexOf("legacy_rows AS"),
    );
    const legacyCte = sql.slice(
      sql.indexOf("legacy_rows AS"),
      sql.indexOf("merged AS"),
    );

    // Faltar em qualquer uma das metades funde as duas filas de curadoria em
    // silêncio, e o sintoma é o curador de uma empresa vendo pergunta de outra.
    expect(clusterCte).toContain("c.tenant_id = $1");
    expect(legacyCte).toContain("tenant_id = $1");
    expect(query.mock.calls[0]?.[1]).toEqual([TENANT, 20]);
  });

  it("usa o default de limite quando não informado", async () => {
    await findPendingQuestions(TENANT);

    expect(query.mock.calls[0]?.[1]).toEqual([TENANT, 20]);
  });

  it("corta as variações no máximo exibido", async () => {
    query.mockResolvedValue({
      rows: [
        {
          cluster_id: 3,
          question: "Entregam em Portugal?",
          asked_count: "9",
          last_asked_at: "2026-01-01T00:00:00.000Z",
          last_similarity: 0.4,
          variants: ["a", "b", "c", "d", "e", "f"],
        },
      ],
    });

    const [row] = await findPendingQuestions(TENANT);

    expect(row?.variants).toHaveLength(4);
    expect(row?.askedCount).toBe(9);
  });
});
