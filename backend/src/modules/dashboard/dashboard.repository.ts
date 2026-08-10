import { query } from "../../config/db.js";

import type { TenantId } from "../tenants/tenant.types.js";

/** Health check — sem tenant de propósito: mede o banco, não um cliente. */
export async function pingDatabase(): Promise<void> {
  await query("SELECT 1");
}

export interface QuestionCountRow {
  question: string;
  count: number;
}

interface RawQuestionCountRow {
  question: string;
  count: string;
}

export interface DashboardMetricsRow {
  totalChats: number;
  answeredChats: number;
  unansweredCount: number;
  totalFaqs: number;
  totalCategories: number;
}

interface RawMetricsRow {
  total_chats: string;
  answered_chats: string;
  unanswered_count: string;
  total_faqs: string;
  total_categories: string;
}

export interface CategoryDistributionRow {
  categoryId: number | null;
  categoryName: string | null;
  count: number;
}

interface RawCategoryRow {
  category_id: number | null;
  category_name: string | null;
  count: string;
}

export interface TimeseriesRow {
  date: string;
  total: number;
  answered: number;
}

interface RawTimeseriesRow {
  date: string;
  total: string;
  answered: string;
}

export async function findDashboardMetrics(
  tenantId: TenantId,
): Promise<DashboardMetricsRow> {
  const result = await query<RawMetricsRow>(
    // `total_chats` é volume bruto (toda interação conta). Já respondidas e
    // sem resposta são medidas SÓ sobre pergunta de negócio: `was_answered`
    // é TRUE para GREETING / IDENTITY / OUT_OF_SCOPE, então contá-las inflava
    // a taxa de resposta com "oi" e "obrigado".
    `SELECT
       (SELECT COUNT(*) FROM interactions WHERE tenant_id = $1)::text     AS total_chats,
       (SELECT COUNT(*) FROM interactions WHERE tenant_id = $1 AND interaction_type = 'FAQ_ANSWERED')::text AS answered_chats,
       (SELECT COUNT(*) FROM interactions WHERE tenant_id = $1 AND interaction_type = 'UNANSWERED_BUSINESS')::text AS unanswered_count,
       (SELECT COUNT(*) FROM faqs WHERE tenant_id = $1)::text             AS total_faqs,
       (SELECT COUNT(*) FROM categories WHERE tenant_id = $1)::text       AS total_categories`,
    [tenantId],
  );

  const row = result.rows[0];
  return {
    totalChats: row ? Number(row.total_chats) : 0,
    answeredChats: row ? Number(row.answered_chats) : 0,
    unansweredCount: row ? Number(row.unanswered_count) : 0,
    totalFaqs: row ? Number(row.total_faqs) : 0,
    totalCategories: row ? Number(row.total_categories) : 0,
  };
}

export async function findByCategoryDistribution(
  tenantId: TenantId,
): Promise<CategoryDistributionRow[]> {
  const result = await query<RawCategoryRow>(
    `SELECT c.id           AS category_id,
            c.name         AS category_name,
            COUNT(i.id)::text AS count
       FROM interactions i
       LEFT JOIN faqs f      ON f.id = i.matched_faq_id
       LEFT JOIN categories c ON c.id = f.category_id
      WHERE i.tenant_id = $1
      GROUP BY c.id, c.name
      ORDER BY COUNT(i.id) DESC, c.name ASC`,
    [tenantId],
  );

  return result.rows.map((row) => ({
    categoryId: row.category_id,
    categoryName: row.category_name,
    count: Number(row.count),
  }));
}

export async function findInteractionsTimeseries(
  tenantId: TenantId,
  days: number,
  timeZone: string,
): Promise<TimeseriesRow[]> {
  const result = await query<RawTimeseriesRow>(
    // O filtro de tenant vai na condição do LEFT JOIN, não num WHERE: num WHERE
    // ele descartaria os dias sem interação e o gráfico perderia os buracos.
    `WITH span AS (
        SELECT generate_series(
                 ((CURRENT_TIMESTAMP AT TIME ZONE $3)::date - ($2::int - 1) * INTERVAL '1 day')::date,
                 (CURRENT_TIMESTAMP AT TIME ZONE $3)::date,
                 INTERVAL '1 day'
               )::date AS day
     )
     SELECT to_char(span.day, 'YYYY-MM-DD')                          AS date,
            COALESCE(COUNT(i.id), 0)::text                            AS total,
            COALESCE(SUM(CASE WHEN i.was_answered THEN 1 ELSE 0 END), 0)::text AS answered
       FROM span
       LEFT JOIN interactions i
              ON i.tenant_id = $1
             AND (i.created_at AT TIME ZONE $3)::date = span.day
             AND i.created_at >= (((CURRENT_TIMESTAMP AT TIME ZONE $3)::date - ($2::int - 1) * INTERVAL '1 day') AT TIME ZONE $3)
      GROUP BY span.day
      ORDER BY span.day ASC`,
    [tenantId, days, timeZone],
  );

  return result.rows.map((row) => ({
    date: row.date,
    total: Number(row.total),
    answered: Number(row.answered),
  }));
}

export async function findTopQuestions(
  tenantId: TenantId,
  limit = 5,
): Promise<QuestionCountRow[]> {
  const result = await query<RawQuestionCountRow>(
    `SELECT t.question AS question, COUNT(i.id)::text AS count
       FROM interactions i
       JOIN faqs f
         ON f.id = i.matched_faq_id
       JOIN faq_translations t
         ON t.faq_id = f.id
        AND t.language = f.canonical_language
        AND t.status = 'approved'
      WHERE i.tenant_id = $1
        AND i.was_answered = TRUE
      GROUP BY f.id, t.question
      ORDER BY COUNT(i.id) DESC
      LIMIT $2`,
    [tenantId, limit],
  );

  return result.rows.map((row) => ({
    question: row.question,
    count: Number(row.count),
  }));
}

export async function findUnansweredQuestions(
  tenantId: TenantId,
  limit = 5,
): Promise<QuestionCountRow[]> {
  const result = await query<RawQuestionCountRow>(
    // O filtro é `interaction_type`, o MESMO que a fila do curador usa. O
    // critério antigo (`matched_faq_id IS NULL OR was_answered = FALSE`) casava
    // GREETING / IDENTITY / OUT_OF_SCOPE — todos gravados com faq nulo — e o
    // card listava "oi" e "obrigado" como perguntas sem resposta, contradizendo
    // o contador logo acima e `/api/curator/pending`.
    `SELECT i.user_query AS question, COUNT(i.id)::text AS count
       FROM interactions i
      WHERE i.tenant_id = $1
        AND i.interaction_type = 'UNANSWERED_BUSINESS'
      GROUP BY i.user_query
      ORDER BY COUNT(i.id) DESC
      LIMIT $2`,
    [tenantId, limit],
  );

  return result.rows.map((row) => ({
    question: row.question,
    count: Number(row.count),
  }));
}
