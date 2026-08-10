import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Este arquivo existe por UMA razão: provar a matriz de guardas do mount.
 *
 * Antes do multi-tenant, todo GET era declarado sem middleware e ficava aberto
 * por omissão — `/dashboard/metrics`, `/api/faqs`, `/api/curator/pending` e
 * `/api/settings` respondiam 200 para qualquer um. Chamar o handler direto (o
 * padrão dos outros testes de controller) não pega isso: só o roteador montado
 * sabe se o guard está lá.
 */
vi.mock("../config/db.js", () => ({
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
  pool: { connect: vi.fn(), end: vi.fn() },
}));

vi.mock("../modules/ai/ollama-client.js", () => ({
  createChatLlm: vi.fn(),
  createEmbeddings: vi.fn(),
}));

const { signAuthToken } = await import("../modules/auth/jwt.js");
const { createServer } = await import("./server.js");

const app = createServer();
const TOKEN = signAuthToken({ userId: 1, tenantId: 1 });

beforeEach(() => {
  vi.clearAllMocks();
});

const GUARDED = [
  "/dashboard/metrics",
  "/dashboard/top-questions",
  "/dashboard/unanswered-questions",
  "/dashboard/by-category",
  "/dashboard/timeseries",
  "/api/faqs",
  "/api/curator/pending",
  "/api/settings",
];

describe("rotas autenticadas", () => {
  it.each(GUARDED)("GET %s responde 401 sem token", async (path) => {
    const res = await request(app).get(path);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      status: "unauthorized",
      code: "missing_token",
    });
  });

  it.each(GUARDED)("GET %s deixa passar com token válido", async (path) => {
    const res = await request(app)
      .get(path)
      .set("Authorization", `Bearer ${TOKEN}`);

    expect(res.status).not.toBe(401);
  });

  it("responde 401 com code e SEM message em header malformado", async () => {
    const res = await request(app)
      .get("/api/settings")
      .set("Authorization", "Bearer lixo");

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("invalid_token");
    expect(res.body).not.toHaveProperty("message");
  });

  it("recusa PUT /api/settings sem token", async () => {
    const res = await request(app).put("/api/settings").send({ name: "X" });

    expect(res.status).toBe(401);
  });

  it("recusa POST /api/curator/approve sem token", async () => {
    const res = await request(app).post("/api/curator/approve").send({});

    expect(res.status).toBe(401);
  });
});

describe("rotas públicas", () => {
  it("GET /health responde sem token (é o healthcheck do compose)", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("GET /api/public/tenants responde sem token", async () => {
    const res = await request(app).get("/api/public/tenants");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [] });
  });

  it("POST /api/auth/login é público e recusa credencial inválida com 401", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "ninguem@admin.com", password: "errada" });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("invalid_credentials");
  });

  it("GET /api/auth/me exige token", async () => {
    const res = await request(app).get("/api/auth/me");

    expect(res.status).toBe(401);
  });

  it("POST /api/chat sem slug responde 404 tenant_not_found", async () => {
    const res = await request(app).post("/api/chat").send({ message: "oi" });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("tenant_not_found");
  });

  it("POST /api/chat com mode admin e sem token responde 401", async () => {
    const res = await request(app)
      .post("/api/chat")
      .send({ message: "oi", mode: "admin", tenantSlug: "acme-shop" });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("missing_token");
  });
});
