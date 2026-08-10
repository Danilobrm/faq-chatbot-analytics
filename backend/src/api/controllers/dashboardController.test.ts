import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../modules/dashboard/dashboard.service.js", async () => {
  const actual = await vi.importActual<
    typeof import("../../modules/dashboard/dashboard.service.js")
  >("../../modules/dashboard/dashboard.service.js");
  return {
    ...actual,
    getHealthReport: vi.fn(),
    getDashboardMetrics: vi.fn(),
    getTopQuestions: vi.fn(),
    getUnansweredQuestions: vi.fn(),
    getByCategoryDistribution: vi.fn(),
    getTimeseries: vi.fn(),
  };
});

const svc = await import("../../modules/dashboard/dashboard.service.js");
const {
  metrics,
  byCategory,
  timeseries,
} = await import("./dashboardController.js");

import { asTenantId } from "../../modules/tenants/tenant.types.js";

const TENANT = asTenantId(1);
/** Requisição já autenticada — é o que `requireAuth` entrega ao controller. */
const AUTH_REQ = { auth: { userId: 9, tenantId: TENANT } };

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
});

describe("dashboardController.metrics", () => {
  it("returns the service payload as JSON", async () => {
    (svc.getDashboardMetrics as ReturnType<typeof vi.fn>).mockResolvedValue({
      totalChats: 10,
      answeredChats: 7,
      responseRate: 0.7,
      unansweredCount: 3,
      totalFaqs: 20,
      totalCategories: 4,
      generatedAt: "2026-08-09T00:00:00.000Z",
    });

    const res = makeRes();
    await metrics({ ...AUTH_REQ } as never, res as never, vi.fn());

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        totalChats: 10,
        responseRate: 0.7,
      }),
    );
  });
});

describe("dashboardController.byCategory", () => {
  it("returns items from the service", async () => {
    (
      svc.getByCategoryDistribution as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      items: [{ categoryId: 1, categoryName: "Contas", count: 5 }],
      generatedAt: "2026-08-09T00:00:00.000Z",
    });

    const res = makeRes();
    await byCategory({ ...AUTH_REQ } as never, res as never, vi.fn());

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({ categoryName: "Contas" }),
        ]),
      }),
    );
  });
});

describe("dashboardController.timeseries", () => {
  it("passes days query param through normalizeDays and forwards tz", async () => {
    (svc.getTimeseries as ReturnType<typeof vi.fn>).mockResolvedValue({
      items: [],
      generatedAt: "2026-08-09T00:00:00.000Z",
    });

    const res = makeRes();
    await timeseries(
      { ...AUTH_REQ, query: { days: "7", tz: "America/Sao_Paulo" } } as never,
      res as never,
      vi.fn(),
    );

    expect(svc.getTimeseries).toHaveBeenCalledWith(TENANT, 7, "America/Sao_Paulo");
  });

  it("falls back to default days + UTC when both are missing", async () => {
    (svc.getTimeseries as ReturnType<typeof vi.fn>).mockResolvedValue({
      items: [],
      generatedAt: "2026-08-09T00:00:00.000Z",
    });

    const res = makeRes();
    await timeseries({ ...AUTH_REQ, query: {} } as never, res as never, vi.fn());

    expect(svc.getTimeseries).toHaveBeenCalledWith(TENANT, 30, "UTC");
  });

  it("caps days at 365 and rejects a bogus tz", async () => {
    (svc.getTimeseries as ReturnType<typeof vi.fn>).mockResolvedValue({
      items: [],
      generatedAt: "2026-08-09T00:00:00.000Z",
    });

    const res = makeRes();
    await timeseries(
      { ...AUTH_REQ, query: { days: "9999", tz: "Not/A_Zone" } } as never,
      res as never,
      vi.fn(),
    );

    expect(svc.getTimeseries).toHaveBeenCalledWith(TENANT, 365, "UTC");
  });
});
