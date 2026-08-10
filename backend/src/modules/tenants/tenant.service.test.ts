import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./tenant.repository.js", () => ({
  findTenantBySlug: vi.fn(),
  findPublicTenants: vi.fn(),
}));

const repository = await import("./tenant.repository.js");
const {
  TenantNotFoundError,
  invalidateTenantCache,
  listPublicTenants,
  resolveTenantBySlug,
} = await import("./tenant.service.js");

const findTenantBySlug = repository.findTenantBySlug as unknown as ReturnType<
  typeof vi.fn
>;
const findPublicTenants =
  repository.findPublicTenants as unknown as ReturnType<typeof vi.fn>;

const ACME = { id: 1, slug: "acme-shop", name: "Acme Shop" };

beforeEach(() => {
  vi.resetAllMocks();
  invalidateTenantCache();
});

describe("resolveTenantBySlug", () => {
  it("resolve o slug para o tenant", async () => {
    findTenantBySlug.mockResolvedValue(ACME);

    await expect(resolveTenantBySlug("acme-shop")).resolves.toEqual(ACME);
    expect(findTenantBySlug).toHaveBeenCalledWith("acme-shop");
  });

  it("normaliza espaço e caixa antes de consultar", async () => {
    findTenantBySlug.mockResolvedValue(ACME);

    await resolveTenantBySlug("  ACME-Shop  ");

    expect(findTenantBySlug).toHaveBeenCalledWith("acme-shop");
  });

  it("cacheia o acerto — três leituras, uma consulta", async () => {
    findTenantBySlug.mockResolvedValue(ACME);

    await resolveTenantBySlug("acme-shop");
    await resolveTenantBySlug("acme-shop");
    await resolveTenantBySlug("acme-shop");

    expect(findTenantBySlug).toHaveBeenCalledTimes(1);
  });

  it("NÃO cacheia o miss — a chave vem de fora e cresceria sem limite", async () => {
    findTenantBySlug.mockResolvedValue(null);

    await expect(resolveTenantBySlug("nao-existe")).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(resolveTenantBySlug("nao-existe")).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    expect(findTenantBySlug).toHaveBeenCalledTimes(2);
  });

  it("invalida um slug específico sem derrubar os outros", async () => {
    findTenantBySlug.mockResolvedValue(ACME);
    await resolveTenantBySlug("acme-shop");
    await resolveTenantBySlug("clinica-vida");
    expect(findTenantBySlug).toHaveBeenCalledTimes(2);

    invalidateTenantCache("acme-shop");
    await resolveTenantBySlug("acme-shop");
    await resolveTenantBySlug("clinica-vida");

    expect(findTenantBySlug).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["nulo", null],
    ["indefinido", undefined],
    ["vazio", "   "],
    ["com espaço no meio", "acme shop"],
    ["com barra", "../etc/passwd"],
    ["com maiúscula inválida no meio", "acme_shop"],
    ["começando com hífen", "-acme"],
  ])("rejeita slug %s sem tocar no banco", async (_label, slug) => {
    await expect(resolveTenantBySlug(slug)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    expect(findTenantBySlug).not.toHaveBeenCalled();
  });

  it("carrega o slug no erro para o frontend renderizar", async () => {
    findTenantBySlug.mockResolvedValue(null);

    const error = await resolveTenantBySlug("some-slug").catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(TenantNotFoundError);
    expect((error as InstanceType<typeof TenantNotFoundError>).slug).toBe(
      "some-slug",
    );
  });
});

describe("listPublicTenants", () => {
  it("repassa a lista do repositório", async () => {
    const items = [
      {
        slug: "acme-shop",
        name: "Acme Shop",
        botName: "Nina",
        botGender: "female" as const,
      },
    ];
    findPublicTenants.mockResolvedValue(items);

    await expect(listPublicTenants()).resolves.toEqual(items);
  });
});
