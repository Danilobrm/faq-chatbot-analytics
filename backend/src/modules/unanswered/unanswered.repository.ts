import { query } from "../../config/db.js";

import type { TenantId } from "../tenants/tenant.types.js";

export interface ClusterMatch {
  id: number;
  representativeText: string;
  similarity: number;
}

export interface OpenCluster {
  id: number;
  language: string;
  representativeText: string;
  embedding: number[];
}

function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

function parseVectorLiteral(literal: string): number[] {
  const inner = literal.trim().replace(/^\[/, "").replace(/\]$/, "");
  if (inner.length === 0) return [];
  return inner.split(",").map(Number);
}

/**
 * Cluster aberto mais próximo do vetor, no mesmo idioma, acima do limiar.
 * `null` quando a pergunta não pertence a nenhum grupo existente.
 */
export async function findNearestOpenCluster(
  tenantId: TenantId,
  vector: number[],
  language: string,
  minSimilarity: number,
): Promise<ClusterMatch | null> {
  const result = await query<{
    id: number;
    representative_text: string;
    similarity: string;
  }>(
    `SELECT c.id,
            c.representative_text,
            (1 - (c.embedding <=> $1::vector))::text AS similarity
       FROM unanswered_clusters c
      WHERE c.tenant_id = $2
        AND c.status = 'open'
        AND c.language = $3
        AND c.embedding IS NOT NULL
      ORDER BY c.embedding <=> $1::vector
      LIMIT 1`,
    [toVectorLiteral(vector), tenantId, language],
  );

  const row = result.rows[0];
  if (!row) return null;

  const similarity = Number(row.similarity);
  if (!Number.isFinite(similarity) || similarity < minSimilarity) return null;

  return {
    id: row.id,
    representativeText: row.representative_text,
    similarity,
  };
}

export async function createCluster(
  tenantId: TenantId,
  language: string,
  text: string,
  vector: number[],
): Promise<number> {
  const result = await query<{ id: number }>(
    `INSERT INTO unanswered_clusters
       (tenant_id, language, representative_text, embedding, hit_count)
     VALUES ($1, $2, $3, $4::vector, 1)
     RETURNING id`,
    [tenantId, language, text, toVectorLiteral(vector)],
  );

  const row = result.rows[0];
  if (!row) throw new Error("Falha ao criar cluster de perguntas sem resposta");
  return row.id;
}

/** Registra mais uma ocorrência. O texto representativo NÃO muda. */
export async function touchCluster(
  tenantId: TenantId,
  clusterId: number,
): Promise<void> {
  await query(
    `UPDATE unanswered_clusters
        SET hit_count = hit_count + 1,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
        AND tenant_id = $2`,
    [clusterId, tenantId],
  );
}

/** Clusters abertos com embedding — entrada da reconciliação. */
export async function findOpenClusters(
  tenantId: TenantId,
  language?: string,
): Promise<OpenCluster[]> {
  const result = await query<{
    id: number;
    language: string;
    representative_text: string;
    embedding: string | null;
  }>(
    `SELECT id, language, representative_text, embedding::text AS embedding
       FROM unanswered_clusters
      WHERE tenant_id = $1
        AND status = 'open'
        AND embedding IS NOT NULL
        AND ($2::text IS NULL OR language = $2)
      ORDER BY hit_count DESC, updated_at DESC`,
    [tenantId, language ?? null],
  );

  return result.rows.map((row) => ({
    id: row.id,
    language: row.language,
    representativeText: row.representative_text,
    embedding: parseVectorLiteral(row.embedding ?? ""),
  }));
}

/**
 * Fraseados distintos que caíram no cluster — o melhor dado de treino de
 * retrieval possível, porque é como as pessoas realmente perguntam.
 * Ordena por frequência: o jeito mais comum vira variação primeiro.
 */
export async function findClusterQuestions(
  tenantId: TenantId,
  clusterId: number,
  limit: number,
): Promise<string[]> {
  const result = await query<{ user_query: string }>(
    `SELECT (array_agg(user_query ORDER BY created_at DESC))[1] AS user_query
       FROM interactions
      WHERE cluster_id = $1
        AND tenant_id = $3
      GROUP BY lower(btrim(user_query))
      ORDER BY COUNT(*) DESC, MAX(created_at) DESC
      LIMIT $2`,
    [clusterId, limit, tenantId],
  );

  return result.rows.map((row) => row.user_query).filter(Boolean);
}

/**
 * Fecha o cluster e tira da fila todas as interações ligadas a ele.
 * Retorna quantas interações saíram — feedback direto para o curador.
 */
export async function resolveCluster(
  tenantId: TenantId,
  clusterId: number,
  faqId: number,
): Promise<number> {
  // Os DOIS updates precisam do escopo. Deixar o segundo sem ele fecharia as
  // interações de um cluster homônimo de outro tenant.
  await query(
    `UPDATE unanswered_clusters
        SET status = 'resolved',
            resolved_by_faq_id = $2,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
        AND tenant_id = $3`,
    [clusterId, faqId, tenantId],
  );

  const result = await query(
    `UPDATE interactions
        SET was_answered = TRUE,
            matched_faq_id = $2,
            interaction_type = 'FAQ_ANSWERED'
      WHERE cluster_id = $1
        AND tenant_id = $3
        AND was_answered = FALSE
        AND interaction_type = 'UNANSWERED_BUSINESS'`,
    [clusterId, faqId, tenantId],
  );

  return result.rowCount ?? 0;
}
