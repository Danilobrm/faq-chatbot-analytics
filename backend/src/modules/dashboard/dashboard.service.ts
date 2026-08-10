import {
  findByCategoryDistribution,
  findDashboardMetrics,
  findInteractionsTimeseries,
  findTopQuestions,
  findUnansweredQuestions,
  pingDatabase,
  type CategoryDistributionRow,
  type QuestionCountRow,
  type TimeseriesRow,
} from "./dashboard.repository.js";

import type { TenantId } from "../tenants/tenant.types.js";

export interface HealthReport {
  status: "ok" | "error";
  database: "connected" | "disconnected";
  message: string;
  checkedAt: string;
}

export interface DashboardMetrics {
  totalChats: number;
  answeredChats: number;
  responseRate: number;
  unansweredCount: number;
  totalFaqs: number;
  totalCategories: number;
  generatedAt: string;
}

export interface QuestionListResponse {
  items: QuestionCountRow[];
  generatedAt: string;
}

export interface CategoryDistributionItem {
  categoryId: number | null;
  categoryName: string | null;
  count: number;
}

export interface CategoryDistributionResponse {
  items: CategoryDistributionItem[];
  generatedAt: string;
}

export interface TimeseriesResponse {
  items: TimeseriesRow[];
  generatedAt: string;
}

export const TIMESERIES_DEFAULT_DAYS = 30;
export const TIMESERIES_MAX_DAYS = 365;
export const TIMESERIES_DEFAULT_TZ = "UTC";

export function normalizeDays(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return TIMESERIES_DEFAULT_DAYS;
  const floored = Math.floor(n);
  if (floored > TIMESERIES_MAX_DAYS) return TIMESERIES_MAX_DAYS;
  return floored;
}

// Accepts only IANA zone names Node's ICU recognizes; anything else falls
// back to UTC. This is the only place `tz` becomes part of a SQL parameter,
// so it's the choke point that keeps `AT TIME ZONE $2` safe.
export function normalizeTimeZone(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return TIMESERIES_DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: raw });
    return raw;
  } catch {
    return TIMESERIES_DEFAULT_TZ;
  }
}

export async function getHealthReport(): Promise<HealthReport> {
  try {
    await pingDatabase();

    return {
      status: "ok",
      database: "connected",
      message: "Database reachable",
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    // `/health` é público (healthcheck do compose). O erro do driver traz host,
    // porta e às vezes credencial — vai para o log, não para o corpo.
    console.error(
      "Health check failed:",
      error instanceof Error ? error.message : String(error),
    );
    return {
      status: "error",
      database: "disconnected",
      message: "Database unreachable",
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function getDashboardMetrics(
  tenantId: TenantId,
): Promise<DashboardMetrics> {
  const row = await findDashboardMetrics(tenantId);
  // Denominador = só pergunta de negócio. Dividir por `totalChats` misturaria
  // saudação e identidade no numerador de baixo e mostraria taxa alta num bot
  // que não respondeu nada.
  const businessChats = row.answeredChats + row.unansweredCount;
  const responseRate = businessChats > 0 ? row.answeredChats / businessChats : 0;

  return {
    totalChats: row.totalChats,
    answeredChats: row.answeredChats,
    responseRate,
    unansweredCount: row.unansweredCount,
    totalFaqs: row.totalFaqs,
    totalCategories: row.totalCategories,
    generatedAt: new Date().toISOString(),
  };
}

export async function getTopQuestions(
  tenantId: TenantId,
  limit = 5,
): Promise<QuestionListResponse> {
  const items = await findTopQuestions(tenantId, limit);
  return { items, generatedAt: new Date().toISOString() };
}

export async function getUnansweredQuestions(
  tenantId: TenantId,
  limit = 5,
): Promise<QuestionListResponse> {
  const items = await findUnansweredQuestions(tenantId, limit);
  return { items, generatedAt: new Date().toISOString() };
}

export async function getByCategoryDistribution(
  tenantId: TenantId,
): Promise<CategoryDistributionResponse> {
  const rows = await findByCategoryDistribution(tenantId);
  const items: CategoryDistributionItem[] = rows.map(
    (row: CategoryDistributionRow) => ({
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      count: row.count,
    }),
  );
  return { items, generatedAt: new Date().toISOString() };
}

export async function getTimeseries(
  tenantId: TenantId,
  days: number = TIMESERIES_DEFAULT_DAYS,
  timeZone: string = TIMESERIES_DEFAULT_TZ,
): Promise<TimeseriesResponse> {
  const items = await findInteractionsTimeseries(tenantId, days, timeZone);
  return { items, generatedAt: new Date().toISOString() };
}
