import {
  getByCategoryDistribution,
  getDashboardMetrics,
  getHealthReport,
  getTimeseries,
  getTopQuestions,
  getUnansweredQuestions,
  normalizeDays,
  normalizeTimeZone,
} from "../../modules/dashboard/dashboard.service.js";
import { tenantOf } from "../utils/authContext.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 50;

function parseLimit(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.floor(n), MAX_LIMIT);
}

export const health = asyncHandler(async (_req, res) => {
  const report = await getHealthReport();

  res.status(report.status === "ok" ? 200 : 500).json(report);
});

export const metrics = asyncHandler(async (req, res) => {
  const report = await getDashboardMetrics(tenantOf(req));

  res.json(report);
});

export const topQuestions = asyncHandler(async (req, res) => {
  const limit = parseLimit(req.query.limit);
  res.json(await getTopQuestions(tenantOf(req), limit));
});

export const unansweredQuestions = asyncHandler(async (req, res) => {
  const limit = parseLimit(req.query.limit);
  res.json(await getUnansweredQuestions(tenantOf(req), limit));
});

export const byCategory = asyncHandler(async (req, res) => {
  res.json(await getByCategoryDistribution(tenantOf(req)));
});

export const timeseries = asyncHandler(async (req, res) => {
  const days = normalizeDays(req.query.days);
  const tz = normalizeTimeZone(req.query.tz);
  res.json(await getTimeseries(tenantOf(req), days, tz));
});
