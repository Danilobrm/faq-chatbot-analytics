import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/db.js", () => ({
  query: vi.fn(),
}));

const db = await import("../../config/db.js");
const { findPublicTenants, findTenantById, findTenantBySlug } = await import(
  "./tenant.repository.js"
);

const query = db.query as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("findTenantBySlug", () => {
  it("filtra por slug e marca o id", async () => {
    query.mockResolvedValue({
      rows: [{ id: 3, slug: "acme-shop", name: "Acme Shop" }],
    });

    await expect(findTenantBySlug("acme-shop")).resolves.toEqual({
      id: 3,
      slug: "acme-shop",
      name: "Acme Shop",
    });
    expect(query.mock.calls[0]?.[0]).toContain("WHERE slug = $1");
    expect(query.mock.calls[0]?.[1]).toEqual(["acme-shop"]);
  });

  it("devolve null quando não existe", async () => {
    query.mockResolvedValue({ rows: [] });

    await expect(findTenantBySlug("nada")).resolves.toBeNull();
  });
});

describe("findTenantById", () => {
  it("filtra por id", async () => {
    query.mockResolvedValue({ rows: [] });

    await findTenantById(9 as never);

    expect(query.mock.calls[0]?.[0]).toContain("WHERE id = $1");
    expect(query.mock.calls[0]?.[1]).toEqual([9]);
  });
});

describe("findPublicTenants", () => {
  it("usa LEFT JOIN + COALESCE para listar tenant sem bot_settings", async () => {
    query.mockResolvedValue({
      rows: [
        { slug: "acme-shop", name: "Acme Shop", bot_name: "Nina", bot_gender: "female" },
        { slug: "novo", name: "Novo", bot_name: "Assistente", bot_gender: "neutral" },
      ],
    });

    await expect(findPublicTenants()).resolves.toEqual([
      { slug: "acme-shop", name: "Acme Shop", botName: "Nina", botGender: "female" },
      { slug: "novo", name: "Novo", botName: "Assistente", botGender: "neutral" },
    ]);

    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain("LEFT JOIN bot_settings");
    expect(sql).toContain("COALESCE(b.name, 'Assistente')");
    expect(sql).toContain("COALESCE(b.gender, 'neutral')");
  });

  it("não projeta o id interno do tenant nem nada de users", async () => {
    query.mockResolvedValue({ rows: [] });

    await findPublicTenants();

    const sql = query.mock.calls[0]?.[0] as string;
    const selectList = sql.slice(sql.indexOf("SELECT"), sql.indexOf("FROM"));

    // t.id só pode aparecer na condição do JOIN, nunca na projeção.
    expect(selectList).not.toMatch(/\bt\.id\b/);
    expect(sql).not.toContain("password_hash");
    expect(sql).not.toContain("users");
  });
});
