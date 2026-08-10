import { describe, expect, it, vi } from "vitest";

import {
  ForbiddenError,
  UnauthorizedError,
} from "../../modules/auth/auth.errors.js";
import { DraftRejectedError } from "../../modules/curator/curator.service.js";
import { InvalidInputError } from "../../modules/errors/invalidInput.error.js";
import { FaqNotFoundError } from "../../modules/faq/faq.service.js";
import { InvalidSettingsError } from "../../modules/settings/settings.service.js";
import { TenantNotFoundError } from "../../modules/tenants/tenant.service.js";
import { errorHandler } from "./errorHandler.js";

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

describe("errorHandler", () => {
  it("maps DraftRejectedError to 422 with code/reason payload", () => {
    const res = makeRes();
    const err = new DraftRejectedError(
      "answer_hallucinated",
      "Resposta inventou fatos.",
    );

    errorHandler(err, {} as never, res as never, vi.fn());

    expect(res.status).toHaveBeenCalledWith(422);
    const payload = res.json.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      status: "rejected",
      code: "answer_hallucinated",
      reason: "Resposta inventou fatos.",
    });
    expect(typeof payload.checkedAt).toBe("string");
  });

  it("maps FaqNotFoundError to 404 with faq_not_found code", () => {
    const res = makeRes();
    const err = new FaqNotFoundError(42, "pt-BR");

    errorHandler(err, {} as never, res as never, vi.fn());

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json.mock.calls[0]?.[0]).toMatchObject({
      status: "not_found",
      code: "faq_not_found",
      faqId: 42,
      language: "pt-BR",
    });
  });

  it("maps InvalidSettingsError to 422 with code/field payload", () => {
    const res = makeRes();

    errorHandler(
      new InvalidSettingsError("unsupported_language", "languages"),
      {} as never,
      res as never,
      vi.fn(),
    );

    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json.mock.calls[0]?.[0]).toMatchObject({
      status: "invalid",
      code: "unsupported_language",
      field: "languages",
    });
  });

  it("maps generic Error to 500 without leaking the driver message", () => {
    const res = makeRes();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    errorHandler(
      new Error("connect ECONNREFUSED 10.0.1.7:5432"),
      {} as never,
      res as never,
      vi.fn(),
    );

    expect(res.status).toHaveBeenCalledWith(500);
    const body = res.json.mock.calls[0]?.[0] as { message: string };
    expect(body).toMatchObject({ status: "error", code: "internal_error" });
    expect(body.message).not.toContain("ECONNREFUSED");
    expect(body.message).not.toContain("10.0.1.7");
    // O detalhe não some — ele vai para o log do servidor.
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it.each([
    ["missing_token"],
    ["invalid_token"],
    ["expired_token"],
    ["invalid_credentials"],
  ] as const)("maps UnauthorizedError(%s) to 401", (code) => {
    const res = makeRes();

    errorHandler(
      new UnauthorizedError(code),
      {} as never,
      res as never,
      vi.fn(),
    );

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json.mock.calls[0]?.[0]).toMatchObject({
      status: "unauthorized",
      code,
    });
  });

  it("never leaks a message on the 401 branch", () => {
    const res = makeRes();

    errorHandler(
      new UnauthorizedError("invalid_credentials"),
      {} as never,
      res as never,
      vi.fn(),
    );

    // O `code` é o contrato — a mensagem seria pt-BR congelado (mata o i18n) e
    // aqui contaria qual metade da credencial estava errada.
    const payload = res.json.mock.calls[0]?.[0];
    expect(payload).not.toHaveProperty("message");
    expect(JSON.stringify(payload)).not.toContain("Não autenticado");
  });

  it("maps ForbiddenError to 403 without a message", () => {
    const res = makeRes();

    errorHandler(
      new ForbiddenError("tenant_mismatch"),
      {} as never,
      res as never,
      vi.fn(),
    );

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0]?.[0]).toMatchObject({
      status: "forbidden",
      code: "tenant_mismatch",
    });
    expect(res.json.mock.calls[0]?.[0]).not.toHaveProperty("message");
  });

  it("maps TenantNotFoundError to 404 carrying the slug", () => {
    const res = makeRes();

    errorHandler(
      new TenantNotFoundError("nao-existe"),
      {} as never,
      res as never,
      vi.fn(),
    );

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json.mock.calls[0]?.[0]).toMatchObject({
      status: "not_found",
      code: "tenant_not_found",
      slug: "nao-existe",
    });
  });

  it("does not echo non-Error thrown values", () => {
    const res = makeRes();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    errorHandler("string-thrown" as never, {} as never, res as never, vi.fn());

    expect(res.status).toHaveBeenCalledWith(500);
    const body = res.json.mock.calls[0]?.[0] as { message: string };
    expect(body).toMatchObject({ status: "error", code: "internal_error" });
    expect(body.message).not.toContain("string-thrown");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("maps InvalidInputError to 422 with code and field", () => {
    const res = makeRes();

    errorHandler(
      new InvalidInputError("faq_id_required", "faqId"),
      {} as never,
      res as never,
      vi.fn(),
    );

    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json.mock.calls[0]?.[0]).toMatchObject({
      status: "invalid",
      code: "faq_id_required",
      field: "faqId",
    });
  });
});
