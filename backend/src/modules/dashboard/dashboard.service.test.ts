import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./dashboard.repository.js", () => ({
  pingDatabase: vi.fn(),
  findTopQuestions: vi.fn(),
  findUnansweredQuestions: vi.fn(),
  findDashboardMetrics: vi.fn(),
  findByCategoryDistribution: vi.fn(),
  findInteractionsTimeseries: vi.fn(),
}));

const repo = await import("./dashboard.repository.js");
const {
  getDashboardMetrics,
  getByCategoryDistribution,
  getTimeseries,
  normalizeDays,
  normalizeTimeZone,
  TIMESERIES_DEFAULT_DAYS,
  TIMESERIES_DEFAULT_TZ,
  TIMESERIES_MAX_DAYS,
} = await import("./dashboard.service.js");

import { asTenantId } from "../tenants/tenant.types.js";

const TENANT = asTenantId(1);

beforeEach(() => {
  vi.resetAllMocks();
});

describe("getDashboardMetrics", () => {
  it("computes responseRate over business questions only", async () => {
    (
      repo.findDashboardMetrics as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      totalChats: 10,
      answeredChats: 7,
      unansweredCount: 3,
      totalFaqs: 42,
      totalCategories: 5,
    });

    const result = await getDashboardMetrics(TENANT);

    expect(result.totalChats).toBe(10);
    expect(result.answeredChats).toBe(7);
    expect(result.unansweredCount).toBe(3);
    expect(result.totalFaqs).toBe(42);
    expect(result.totalCategories).toBe(5);
    // 7 / (7 + 3) — `totalChats` (10) inclui saudação e identidade, que não
    // são perguntas e não podem entrar no denominador da taxa de resposta.
    expect(result.responseRate).toBeCloseTo(0.7, 5);
    expect(typeof result.generatedAt).toBe("string");
  });

  it("ignores greetings inflating totalChats when rating the response", async () => {
    (
      repo.findDashboardMetrics as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      // 100 conversas, mas só 4 perguntas de negócio — 1 respondida.
      totalChats: 100,
      answeredChats: 1,
      unansweredCount: 3,
      totalFaqs: 42,
      totalCategories: 5,
    });

    const result = await getDashboardMetrics(TENANT);

    expect(result.responseRate).toBeCloseTo(0.25, 5);
  });

  it("guards against division by zero when there is no business question", async () => {
    (
      repo.findDashboardMetrics as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      totalChats: 0,
      answeredChats: 0,
      unansweredCount: 0,
      totalFaqs: 0,
      totalCategories: 0,
    });

    const result = await getDashboardMetrics(TENANT);
    expect(result.responseRate).toBe(0);
  });
});

describe("getByCategoryDistribution", () => {
  it("maps repository rows into items and preserves null category", async () => {
    (
      repo.findByCategoryDistribution as ReturnType<typeof vi.fn>
    ).mockResolvedValue([
      { categoryId: 1, categoryName: "Contas", count: 12 },
      { categoryId: null, categoryName: null, count: 3 },
    ]);

    const result = await getByCategoryDistribution(TENANT);

    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toEqual({
      categoryId: 1,
      categoryName: "Contas",
      count: 12,
    });
    expect(result.items[1]).toEqual({
      categoryId: null,
      categoryName: null,
      count: 3,
    });
  });
});

describe("getTimeseries", () => {
  it("delegates to repository with days + timeZone arguments", async () => {
    (
      repo.findInteractionsTimeseries as ReturnType<typeof vi.fn>
    ).mockResolvedValue([{ date: "2026-08-01", total: 5, answered: 4 }]);

    const result = await getTimeseries(TENANT, 7, "America/Sao_Paulo");

    expect(repo.findInteractionsTimeseries).toHaveBeenCalledWith(
      TENANT,
      7,
      "America/Sao_Paulo",
    );
    expect(result.items).toEqual([
      { date: "2026-08-01", total: 5, answered: 4 },
    ]);
  });

  it("defaults to TIMESERIES_DEFAULT_DAYS + TIMESERIES_DEFAULT_TZ", async () => {
    (
      repo.findInteractionsTimeseries as ReturnType<typeof vi.fn>
    ).mockResolvedValue([]);

    await getTimeseries(TENANT);
    expect(repo.findInteractionsTimeseries).toHaveBeenCalledWith(
      TENANT,
      TIMESERIES_DEFAULT_DAYS,
      TIMESERIES_DEFAULT_TZ,
    );
  });
});

describe("normalizeDays", () => {
  it("falls back to default for invalid input", () => {
    expect(normalizeDays(undefined)).toBe(TIMESERIES_DEFAULT_DAYS);
    expect(normalizeDays("abc")).toBe(TIMESERIES_DEFAULT_DAYS);
    expect(normalizeDays(-3)).toBe(TIMESERIES_DEFAULT_DAYS);
    expect(normalizeDays(0)).toBe(TIMESERIES_DEFAULT_DAYS);
  });

  it("caps at TIMESERIES_MAX_DAYS", () => {
    expect(normalizeDays(1000)).toBe(TIMESERIES_MAX_DAYS);
    expect(normalizeDays(TIMESERIES_MAX_DAYS + 1)).toBe(TIMESERIES_MAX_DAYS);
  });

  it("floors fractional values", () => {
    expect(normalizeDays("14.9")).toBe(14);
    expect(normalizeDays(7.4)).toBe(7);
  });
});

describe("normalizeTimeZone", () => {
  it("accepts valid IANA zone names", () => {
    expect(normalizeTimeZone("America/Sao_Paulo")).toBe("America/Sao_Paulo");
    expect(normalizeTimeZone("Europe/Lisbon")).toBe("Europe/Lisbon");
    expect(normalizeTimeZone("UTC")).toBe("UTC");
  });

  it("falls back to UTC for junk, empty, non-string, or unknown zones", () => {
    expect(normalizeTimeZone(undefined)).toBe(TIMESERIES_DEFAULT_TZ);
    expect(normalizeTimeZone("")).toBe(TIMESERIES_DEFAULT_TZ);
    expect(normalizeTimeZone(42)).toBe(TIMESERIES_DEFAULT_TZ);
    expect(normalizeTimeZone("Not/A_Zone")).toBe(TIMESERIES_DEFAULT_TZ);
    // Would-be SQL-injection payload — rejected because it isn't a real zone.
    expect(normalizeTimeZone("UTC'; DROP TABLE interactions; --")).toBe(
      TIMESERIES_DEFAULT_TZ,
    );
  });
});
