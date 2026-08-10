import { query } from "../../../config/db.js";

import type { TenantId } from "../../tenants/tenant.types.js";

export interface VectorSearchHit {
  faqId: number;
  variationId: number;
  variationText: string;
  language: string;
  question: string;
  answer: string;
  similarity: number;
}

interface HitRow {
  faq_id: number;
  variation_id: number;
  variation_text: string;
  language: string;
  question: string;
  answer: string;
  similarity: string;
}

function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

/**
 * Busca semântica restrita ao tenant e ao idioma do usuário.
 * JOIN em faq_translations garante que a resposta retornada está
 * aprovada e na língua correta; o filtro em `f.tenant_id` garante que ela
 * pertence a quem perguntou.
 *
 * `faq_variations` não tem coluna `tenant_id` de propósito — o JOIN em `faqs`
 * já existia, então o escopo sai de graça e não há coluna denormalizada para
 * dessincronizar.
 */
export async function searchVectors(
  tenantId: TenantId,
  vector: number[],
  language: string,
  limit = 3,
): Promise<VectorSearchHit[]> {
  const literal = toVectorLiteral(vector);
  const result = await query<HitRow>(
    `SELECT v.faq_id                                 AS faq_id,
            v.id                                     AS variation_id,
            v.variation_text                         AS variation_text,
            v.language                               AS language,
            t.question                               AS question,
            t.answer                                 AS answer,
            (1 - (v.embedding <=> $1::vector))::text AS similarity
       FROM faq_variations v
       JOIN faqs f
         ON f.id = v.faq_id
       JOIN faq_translations t
         ON t.faq_id = v.faq_id
        AND t.language = v.language
      WHERE f.tenant_id = $2
        AND f.status = 'active'
        AND t.status = 'approved'
        AND v.language = $3
      ORDER BY v.embedding <=> $1::vector
      LIMIT $4`,
    [literal, tenantId, language, limit],
  );

  return result.rows.map((row) => ({
    faqId: row.faq_id,
    variationId: row.variation_id,
    variationText: row.variation_text,
    language: row.language,
    question: row.question,
    answer: row.answer,
    similarity: Number(row.similarity),
  }));
}

export async function insertVariation(
  tenantId: TenantId,
  faqId: number,
  language: string,
  text: string,
  vector: number[],
): Promise<void> {
  const literal = toVectorLiteral(vector);
  // INSERT ... SELECT com guard: uma faqId de outro tenant simplesmente não
  // insere nada, em vez de plantar a variação na base alheia.
  await query(
    `INSERT INTO faq_variations (faq_id, language, variation_text, embedding)
     SELECT $1, $2, $3, $4::vector
      WHERE EXISTS (
        SELECT 1 FROM faqs f WHERE f.id = $1 AND f.tenant_id = $5
      )`,
    [faqId, language, text, literal, tenantId],
  );
}

/**
 * Insere a variação apenas se aquele texto ainda não existir para o par
 * (faq, idioma). Usado na promoção automática de perguntas reais, que pode
 * reprocessar o mesmo texto em rodadas diferentes de reconciliação.
 * Retorna `true` quando de fato inseriu.
 */
export async function insertVariationIfAbsent(
  tenantId: TenantId,
  faqId: number,
  language: string,
  text: string,
  vector: number[],
): Promise<boolean> {
  const literal = toVectorLiteral(vector);
  const result = await query(
    `INSERT INTO faq_variations (faq_id, language, variation_text, embedding)
     SELECT $1, $2, $3, $4::vector
      WHERE EXISTS (
        SELECT 1 FROM faqs f WHERE f.id = $1 AND f.tenant_id = $5
      )
        AND NOT EXISTS (
        SELECT 1
          FROM faq_variations
         WHERE faq_id = $1
           AND language = $2
           AND lower(btrim(variation_text)) = lower(btrim($3))
      )`,
    [faqId, language, text, literal, tenantId],
  );

  return (result.rowCount ?? 0) > 0;
}

/**
 * Remove variações de um FAQ. Se `language` for informado, restringe àquele idioma.
 */
export async function deleteVariationsForFaq(
  tenantId: TenantId,
  faqId: number,
  language?: string,
): Promise<void> {
  const tenantGuard = `AND EXISTS (
        SELECT 1 FROM faqs f
         WHERE f.id = faq_variations.faq_id AND f.tenant_id = $2
      )`;

  if (language) {
    await query(
      `DELETE FROM faq_variations
        WHERE faq_id = $1
          AND language = $3
          ${tenantGuard}`,
      [faqId, tenantId, language],
    );
  } else {
    await query(
      `DELETE FROM faq_variations
        WHERE faq_id = $1
          ${tenantGuard}`,
      [faqId, tenantId],
    );
  }
}
