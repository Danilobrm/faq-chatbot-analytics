import { query } from "../../config/db.js";

import type { TenantId } from "../tenants/tenant.types.js";

export interface PendingQuestion {
  question: string;
  askedCount: number;
  lastAskedAt: string;
  lastSimilarity: number | null;
  /** Cluster semântico. `null` = linha legada, agrupada só por texto. */
  clusterId: number | null;
  /** Outros fraseados da mesma pergunta que caíram no cluster. */
  variants: string[];
}

/**
 * Agrupa `interactions` não respondidas por texto normalizado da query.
 * Serve como fila de curadoria — perguntas que a IA ainda não sabe responder.
 *
 * Normalização em SQL: lower + fold de acento (translate) + strip de
 * pontuação e colapso de espaço (regexp_replace). Isso faz "vocês entregam
 * em Portugal?" e "voces entregam em portugal" caírem no mesmo bucket.
 * Display usa a forma original mais recente.
 */
function normalizedExpr(column: string): string {
  return `
    trim(
      regexp_replace(
        regexp_replace(
          lower(
            translate(
              ${column},
              'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
              'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'
            )
          ),
          '[[:punct:]]+', '', 'g'
        ),
        '\\s+', ' ', 'g'
      )
    )
  `;
}

/** Quantos fraseados alternativos do cluster o curador vê na fila. */
const MAX_VARIANTS = 4;

/**
 * Fila de curadoria. Duas fontes unidas:
 *
 * - `cluster_rows`: interações já clusterizadas — agrupadas por SIGNIFICADO,
 *   então "Entregam em Portugal?" e "Fazem entrega pra Portugal?" viram uma
 *   linha só, com os dois fraseados em `variants`.
 * - `legacy_rows`: interações anteriores ao clustering (`cluster_id IS NULL`),
 *   ainda agrupadas pelo texto normalizado. Sem isso a fila apareceria vazia
 *   logo após a migração.
 *
 * As DUAS CTEs precisam do filtro de tenant. Esquecer em qualquer uma das
 * metades funde as duas filas de curadoria em silêncio — e o sintoma é o
 * curador de uma empresa vendo pergunta de cliente de outra.
 */
export async function findPendingQuestions(
  tenantId: TenantId,
  limit = 20,
): Promise<PendingQuestion[]> {
  const result = await query<{
    cluster_id: number | null;
    question: string;
    asked_count: string;
    last_asked_at: string;
    last_similarity: number | null;
    variants: string[] | null;
  }>(
    `WITH cluster_rows AS (
        SELECT c.id                                  AS cluster_id,
               c.representative_text                 AS question,
               ${normalizedExpr("c.representative_text")} AS norm_key,
               COUNT(i.id)                           AS asked_count,
               MAX(i.created_at)                     AS last_asked_at,
               MAX(i.similarity_score)               AS last_similarity,
               array_remove(
                 array_agg(DISTINCT i.user_query)
                 FILTER (WHERE lower(btrim(i.user_query))
                            <> lower(btrim(c.representative_text))),
                 NULL
               )                                     AS variants
          FROM unanswered_clusters c
          JOIN interactions i
            ON i.cluster_id = c.id
           AND i.was_answered = FALSE
           AND i.interaction_type = 'UNANSWERED_BUSINESS'
         WHERE c.tenant_id = $1
           AND c.status = 'open'
         GROUP BY c.id, c.representative_text
      ),
      legacy_rows AS (
        SELECT ${normalizedExpr("user_query")}       AS norm_key,
               (array_agg(user_query ORDER BY created_at DESC))[1] AS question,
               COUNT(*)                              AS asked_count,
               MAX(created_at)                       AS last_asked_at,
               MAX(similarity_score)                 AS last_similarity
          FROM interactions
         WHERE tenant_id = $1
           AND was_answered = FALSE
           AND interaction_type = 'UNANSWERED_BUSINESS'
           AND cluster_id IS NULL
         GROUP BY ${normalizedExpr("user_query")}
      ),
      merged AS (
        SELECT
          c.cluster_id                                       AS cluster_id,
          COALESCE(c.question, l.question)                   AS question,
          COALESCE(c.asked_count, 0) + COALESCE(l.asked_count, 0) AS asked_count,
          GREATEST(c.last_asked_at, l.last_asked_at)         AS last_asked_at,
          GREATEST(c.last_similarity, l.last_similarity)     AS last_similarity,
          COALESCE(c.variants, ARRAY[]::text[])              AS variants
        FROM cluster_rows c
        FULL OUTER JOIN legacy_rows l
          ON l.norm_key = c.norm_key
      )
      SELECT cluster_id, question, asked_count, last_asked_at,
             last_similarity, variants
        FROM merged
       ORDER BY asked_count DESC, last_asked_at ASC
       LIMIT $2`,
    [tenantId, limit],
  );

  return result.rows.map((r) => ({
    clusterId: r.cluster_id,
    question: r.question,
    askedCount: Number(r.asked_count),
    lastAskedAt: r.last_asked_at,
    lastSimilarity: r.last_similarity,
    variants: (r.variants ?? []).slice(0, MAX_VARIANTS),
  }));
}
