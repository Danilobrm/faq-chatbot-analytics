import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/db.js", () => ({
  query: vi.fn(),
}));

const db = await import("../../config/db.js");
const { asTenantId } = await import("../tenants/tenant.types.js");
const { logInteraction, markAnsweredByTexts } = await import(
  "./interactions.repository.js"
);

const query = db.query as unknown as ReturnType<typeof vi.fn>;
const TENANT = asTenantId(7);

beforeEach(() => {
  vi.resetAllMocks();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

describe("logInteraction", () => {
  it("grava o tenant dono da conversa", async () => {
    await logInteraction(TENANT, {
      sessionId: "s1",
      userQuery: "oi",
      matchedFaqId: null,
      similarityScore: null,
      wasAnswered: false,
      interactionType: "UNANSWERED_BUSINESS",
    });

    const sql = query.mock.calls[0]?.[0] as string;
    const params = query.mock.calls[0]?.[1] as unknown[];
    expect(sql).toContain("tenant_id");
    expect(params[0]).toBe(TENANT);
  });
});

describe("markAnsweredByTexts", () => {
  it("escopa o UPDATE por tenant", async () => {
    query.mockResolvedValue({ rowCount: 3 });

    await markAnsweredByTexts(TENANT, ["Aceitam Pix?"], 42);

    const sql = query.mock.calls[0]?.[0] as string;
    const params = query.mock.calls[0]?.[1] as unknown[];
    expect(sql).toContain("tenant_id = $3");
    expect(params[2]).toBe(TENANT);
  });

  it("REGRESSÃO: publicar num tenant não pode fechar pendência de outro", async () => {
    // Este UPDATE casa por TEXTO normalizado. Sem o escopo, publicar
    // "Aceitam Pix?" na Acme fecharia a mesma pergunta pendente na Clínica —
    // e o curador de lá perderia o item da fila sem ter respondido nada.
    query.mockResolvedValue({ rowCount: 1 });

    await markAnsweredByTexts(TENANT, ["Aceitam Pix?"], 42);

    const sql = query.mock.calls[0]?.[0] as string;
    const whereClause = sql.slice(sql.indexOf("WHERE"));
    expect(whereClause).toContain("tenant_id");
  });

  it("normaliza acento e pontuação antes de comparar", async () => {
    query.mockResolvedValue({ rowCount: 0 });

    await markAnsweredByTexts(TENANT, ["  Vocês  ENTREGAM, em Portugal?  "], 1);

    const params = query.mock.calls[0]?.[1] as unknown[];
    expect(params[1]).toEqual(["voces entregam em portugal"]);
  });

  it("não toca no banco quando não há texto utilizável", async () => {
    await expect(markAnsweredByTexts(TENANT, ["", "   "], 1)).resolves.toBe(0);
    expect(query).not.toHaveBeenCalled();
  });
});
