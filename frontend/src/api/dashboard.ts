import { request } from './client.ts';

export interface QuestionItem {
  question: string;
  count: number;
}

interface QuestionListResponse {
  items: QuestionItem[];
  generatedAt: string;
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

export interface CategoryDistributionItem {
  categoryId: number | null;
  categoryName: string | null;
  count: number;
}

export interface CategoryDistributionResponse {
  items: CategoryDistributionItem[];
  generatedAt: string;
}

export interface TimeseriesItem {
  date: string;
  total: number;
  answered: number;
}

export interface TimeseriesResponse {
  items: TimeseriesItem[];
  generatedAt: string;
}

export function fetchTopQuestions(limit = 5): Promise<QuestionListResponse> {
  return request<QuestionListResponse>(
    `/dashboard/top-questions?limit=${limit}`,
  );
}

export function fetchUnansweredQuestions(
  limit = 5,
): Promise<QuestionListResponse> {
  return request<QuestionListResponse>(
    `/dashboard/unanswered-questions?limit=${limit}`,
  );
}

export function fetchDashboardMetrics(): Promise<DashboardMetrics> {
  return request<DashboardMetrics>('/dashboard/metrics');
}

export function fetchByCategoryDistribution(): Promise<CategoryDistributionResponse> {
  return request<CategoryDistributionResponse>('/dashboard/by-category');
}

function resolveBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function fetchTimeseries(
  days = 30,
  timeZone: string = resolveBrowserTimeZone(),
): Promise<TimeseriesResponse> {
  const params = new URLSearchParams({ days: String(days), tz: timeZone });
  return request<TimeseriesResponse>(`/dashboard/timeseries?${params}`);
}
