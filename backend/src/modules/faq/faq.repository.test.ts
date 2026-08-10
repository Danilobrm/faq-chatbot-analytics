import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/db.js", () => ({
  query: vi.fn(),
}));

const db = await import("../../config/db.js");
const { asTenantId } = await import("../tenants/tenant.types.js");
const { findApprovedTranslation, findFaqs, saveFaq, saveTranslation } =
  await import("./faq.repository.js");

const query = db.query as unknown as ReturnType<typeof vi.fn>;
const TENANT = asTenantId(7);

beforeEach(() => {
  vi.resetAllMocks();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

const sql = (i = 0) => query.mock.calls[i]?.[0] as string;
const params = (i = 0) => query.mock.calls[i]?.[1] as unknown[];

describe("findFaqs", () => {
  it("filtra por tenant (antes não havia WHERE nenhum)", async () => {
    await findFaqs(TENANT, "en");

    expect(sql()).toContain("WHERE f.tenant_id = $1");
    expect(params()).toEqual([TENANT, "en"]);
  });

  it("cai na língua canônica quando nenhuma é pedida", async () => {
    await findFaqs(TENANT);

    expect(sql()).toContain("COALESCE($2, f.canonical_language)");
    expect(params()).toEqual([TENANT, null]);
  });

  // Sem este filtro um rascunho aparecia no menu de sugestões do chat público
  // e o bot caía no fallback ao ser perguntado o que ele mesmo sugeriu —
  // `searchVectors` sempre filtrou `f.status = 'active'`.
  it("lista só FAQ publicada — mesmo filtro do searchVectors", async () => {
    await findFaqs(TENANT);

    expect(sql()).toContain("f.status = 'active'");
  });
});

describe("findApprovedTranslation", () => {
  it("escopa por tenant — é a barreira de isolamento do /curator/link", async () => {
    await findApprovedTranslation(TENANT, 42, "pt-BR");

    expect(sql()).toContain("f.tenant_id = $1");
    expect(params()).toEqual([TENANT, 42, "pt-BR"]);
  });

  it("devolve null para FAQ de outro tenant (vira 404 no serviço)", async () => {
    query.mockResolvedValue({ rows: [] });

    await expect(
      findApprovedTranslation(TENANT, 42, "pt-BR"),
    ).resolves.toBeNull();
  });
});

describe("saveFaq", () => {
  it("grava o tenant e propaga o escopo para a tradução", async () => {
    query.mockResolvedValue({
      rows: [
        {
          id: 10,
          category_id: 2,
          canonical_language: "pt-BR",
          status: "active",
          source_version: 1,
          created_at: "2026-01-01",
        },
      ],
    });

    await saveFaq(TENANT, { question: "q", answer: "a", categoryId: 2 });

    expect(sql(0)).toContain("INSERT INTO faqs (tenant_id");
    expect(params(0)?.[0]).toBe(TENANT);
    // A segunda chamada é o saveTranslation interno.
    expect(sql(1)).toContain("faq_translations");
    expect(params(1)).toContain(TENANT);
  });
});

describe("saveTranslation", () => {
  it("guarda o upsert por tenant do FAQ", async () => {
    await saveTranslation(TENANT, {
      faqId: 10,
      language: "pt-BR",
      question: "q",
      answer: "a",
    });

    // faq_translations não tem tenant_id: o escopo vem do EXISTS em faqs.
    // Sem ele, um faqId alheio sobrescreveria resposta aprovada de outro.
    expect(sql()).toContain("EXISTS");
    expect(sql()).toContain("f.tenant_id = $7");
    expect(sql()).toContain("ON CONFLICT (faq_id, language) DO UPDATE");
    expect(params()?.[6]).toBe(TENANT);
  });
});
