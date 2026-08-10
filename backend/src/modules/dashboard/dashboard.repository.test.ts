import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/db.js", () => ({
  query: vi.fn(),
}));

const db = await import("../../config/db.js");
const {
  findDashboardMetrics,
  findByCategoryDistribution,
  findInteractionsTimeseries,
  findUnansweredQuestions,
} = await import("./dashboard.repository.js");

import { asTenantId } from "../tenants/tenant.types.js";

const TENANT = asTenantId(1);

const query = db.query as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("findDashboardMetrics", () => {
  it("returns numeric counts from the aggregate row", async () => {
    query.mockResolvedValue({
      rows: [
        {
          total_chats: "11",
          answered_chats: "8",
          unanswered_count: "3",
          total_faqs: "20",
          total_categories: "4",
        },
      ],
    });

    const result = await findDashboardMetrics(TENANT);

    expect(result).toEqual({
      totalChats: 11,
      answeredChats: 8,
      unansweredCount: 3,
      totalFaqs: 20,
      totalCategories: 4,
    });
    // sanity: SQL uses the tables we depend on
    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain("FROM interactions");
    expect(sql).toContain("FROM faqs");
    expect(sql).toContain("FROM categories");
    // `was_answered` é TRUE para GREETING / IDENTITY / OUT_OF_SCOPE: contar por
    // ele inflaria respondidas com "oi" e "obrigado".
    expect(sql).toContain("interaction_type = 'FAQ_ANSWERED'");
    expect(sql).toContain("interaction_type = 'UNANSWERED_BUSINESS'");
    expect(sql).not.toContain("was_answered");
  });

  it("returns zeros when the query returns no rows", async () => {
    query.mockResolvedValue({ rows: [] });

    const result = await findDashboardMetrics(TENANT);

    expect(result).toEqual({
      totalChats: 0,
      answeredChats: 0,
      unansweredCount: 0,
      totalFaqs: 0,
      totalCategories: 0,
    });
  });
});

describe("findByCategoryDistribution", () => {
  it("returns items with numeric counts and preserves null bucket", async () => {
    query.mockResolvedValue({
      rows: [
        { category_id: 1, category_name: "Contas", count: "12" },
        { category_id: null, category_name: null, count: "3" },
      ],
    });

    const result = await findByCategoryDistribution(TENANT);

    expect(result).toEqual([
      { categoryId: 1, categoryName: "Contas", count: 12 },
      { categoryId: null, categoryName: null, count: 3 },
    ]);
    const sql = query.mock.calls[0]?.[0] as string;
    // LEFT JOIN so null category still gets a row
    expect(sql).toContain("LEFT JOIN faqs");
    expect(sql).toContain("LEFT JOIN categories");
  });
});

describe("findInteractionsTimeseries", () => {
  it("passes days + timeZone as $1/$2 and buckets days in that zone", async () => {
    query.mockResolvedValue({
      rows: [
        { date: "2026-08-01", total: "5", answered: "4" },
        { date: "2026-08-02", total: "0", answered: "0" },
      ],
    });

    const result = await findInteractionsTimeseries(TENANT, 30, "America/Sao_Paulo");

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[1]).toEqual([TENANT, 30, "America/Sao_Paulo"]);
    expect(result).toEqual([
      { date: "2026-08-01", total: 5, answered: 4 },
      { date: "2026-08-02", total: 0, answered: 0 },
    ]);
    const sql = query.mock.calls[0]?.[0] as string;
    // The zone must be applied both to the span and to the join predicate,
    // otherwise "today" and "the day this interaction happened" disagree.
    expect(sql).toContain("AT TIME ZONE $3");
    expect(sql).toContain("generate_series");
    // tz must go through a parameter, never string-interpolated into SQL.
    expect(sql).not.toContain("America/Sao_Paulo");
  });
});

describe("findUnansweredQuestions", () => {
  it("filters by interaction_type, the same criterion as the curator queue", async () => {
    query.mockResolvedValue({
      rows: [{ question: "Vocês entregam no sábado?", count: "4" }],
    });

    const result = await findUnansweredQuestions(TENANT, 5);

    expect(result).toEqual([
      { question: "Vocês entregam no sábado?", count: 4 },
    ]);
    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain("interaction_type = 'UNANSWERED_BUSINESS'");
    // O critério antigo casava saudação (faq nulo + was_answered TRUE).
    expect(sql).not.toContain("matched_faq_id IS NULL");
    expect(query.mock.calls[0]?.[1]).toEqual([TENANT, 5]);
  });
});
