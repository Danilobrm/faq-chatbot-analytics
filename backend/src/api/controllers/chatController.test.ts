import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../modules/ai/llm.js", () => ({
  generateChatReply: vi.fn(),
}));

vi.mock("../../modules/tenants/tenant.service.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../modules/tenants/tenant.service.js")
    >();
  return { ...actual, resolveTenantBySlug: vi.fn() };
});

const llm = await import("../../modules/ai/llm.js");
const tenants = await import("../../modules/tenants/tenant.service.js");
const { UnauthorizedError } = await import(
  "../../modules/auth/auth.errors.js"
);
const { asTenantId } = await import("../../modules/tenants/tenant.types.js");
const { sendChatMessage } = await import("./chatController.js");

const generateChatReply = llm.generateChatReply as ReturnType<typeof vi.fn>;
const resolveTenantBySlug = tenants.resolveTenantBySlug as ReturnType<
  typeof vi.fn
>;

const ACME = asTenantId(1);
const VIDA = asTenantId(2);

function makeRes() {
  const res: {
    status: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
  } = {
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

beforeEach(() => {
  vi.resetAllMocks();
  generateChatReply.mockResolvedValue({ status: "ok", reply: "resposta" });
});

describe("sendChatMessage — visitante anônimo (slug)", () => {
  it("resolve o tenant pelo slug e repassa o corpo", async () => {
    resolveTenantBySlug.mockResolvedValue({
      id: ACME,
      slug: "acme-shop",
      name: "Acme Shop",
    });
    const res = makeRes();

    await sendChatMessage(
      { body: { message: "oi", tenantSlug: "acme-shop" } } as never,
      res as never,
      vi.fn(),
    );

    expect(resolveTenantBySlug).toHaveBeenCalledWith("acme-shop");
    expect(generateChatReply).toHaveBeenCalledWith(ACME, {
      message: "oi",
      tenantSlug: "acme-shop",
    });
    // asyncHandler não devolve a promise, então a resposta chega um tick
    // depois do await — a mesma razão do vi.waitFor nos outros controllers.
    await vi.waitFor(() =>
      expect(res.json).toHaveBeenCalledWith({
        status: "ok",
        reply: "resposta",
      }),
    );
  });

  it("propaga TenantNotFoundError de slug desconhecido para o errorHandler", async () => {
    const notFound = new tenants.TenantNotFoundError("nao-existe");
    resolveTenantBySlug.mockRejectedValue(notFound);
    const next = vi.fn();

    sendChatMessage(
      { body: { message: "oi", tenantSlug: "nao-existe" } } as never,
      makeRes() as never,
      next,
    );

    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(notFound));
    expect(generateChatReply).not.toHaveBeenCalled();
  });

  it("trata slug ausente como tenant não encontrado", async () => {
    const notFound = new tenants.TenantNotFoundError(null);
    resolveTenantBySlug.mockRejectedValue(notFound);
    const next = vi.fn();

    sendChatMessage({ body: { message: "oi" } } as never, makeRes() as never, next);

    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(notFound));
    expect(resolveTenantBySlug).toHaveBeenCalledWith(undefined);
  });

  it('recusa mode "admin" sem token', async () => {
    const next = vi.fn();

    sendChatMessage(
      { body: { message: "oi", tenantSlug: "acme-shop", mode: "admin" } } as never,
      makeRes() as never,
      next,
    );

    // Sem esta barreira qualquer visitante desligaria logInteraction +
    // assignCluster e as perguntas sumiriam do dashboard e da fila.
    await vi.waitFor(() => {
      expect(next).toHaveBeenCalledWith(expect.any(UnauthorizedError));
    });
    expect(next.mock.calls[0]?.[0]).toMatchObject({ code: "missing_token" });
    expect(generateChatReply).not.toHaveBeenCalled();
    expect(resolveTenantBySlug).not.toHaveBeenCalled();
  });
});

describe("sendChatMessage — admin autenticado (token)", () => {
  it("usa o tenant do token", async () => {
    const res = makeRes();

    await sendChatMessage(
      {
        auth: { userId: 9, tenantId: VIDA },
        body: { message: "oi", mode: "admin" },
      } as never,
      res as never,
      vi.fn(),
    );

    expect(generateChatReply).toHaveBeenCalledWith(VIDA, {
      message: "oi",
      mode: "admin",
    });
    expect(resolveTenantBySlug).not.toHaveBeenCalled();
  });

  it("TOKEN VENCE SLUG — slug conflitante no corpo é ignorado", async () => {
    const res = makeRes();

    await sendChatMessage(
      {
        auth: { userId: 9, tenantId: VIDA },
        body: { message: "oi", tenantSlug: "acme-shop" },
      } as never,
      res as never,
      vi.fn(),
    );

    // Um admin da Clínica abrindo /chat/acme-shop não pode escrever na base
    // da Acme só porque o slug estava na URL.
    expect(generateChatReply.mock.calls[0]?.[0]).toBe(VIDA);
    expect(resolveTenantBySlug).not.toHaveBeenCalled();
  });
});

describe("sendChatMessage — encanamento", () => {
  it("forwards rejections to next (asyncHandler wiring)", async () => {
    const err = new Error("boom");
    resolveTenantBySlug.mockResolvedValue({
      id: ACME,
      slug: "acme-shop",
      name: "Acme Shop",
    });
    generateChatReply.mockRejectedValue(err);
    const next = vi.fn();

    sendChatMessage(
      { body: { tenantSlug: "acme-shop" } } as never,
      makeRes() as never,
      next,
    );

    // asyncHandler não retorna a promise — aguarda o catch(next) rodar.
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(err));
  });
});
