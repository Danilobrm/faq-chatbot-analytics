import { query } from "../../config/db.js";

import type { TenantId } from "../tenants/tenant.types.js";

export type FaqStatus = "active" | "draft";
export type TranslationStatus = "approved" | "draft" | "stale";

export interface FaqInput {
  question: string;
  answer: string;
  categoryId?: number | null;
  status?: FaqStatus;
  canonicalLanguage?: string;
}

export interface TranslationInput {
  faqId: number;
  language: string;
  question: string;
  answer: string;
  status?: TranslationStatus;
  sourceVersion?: number;
}

export interface Faq {
  id: number;
  categoryId: number | null;
  canonicalLanguage: string;
  status: FaqStatus;
  sourceVersion: number;
  createdAt: string;
  question: string;
  answer: string;
  language: string;
}

interface FaqJoinRow {
  id: number;
  category_id: number | null;
  canonical_language: string;
  status: FaqStatus;
  source_version: number;
  created_at: string;
  question: string;
  answer: string;
  language: string;
}

function mapJoinRow(row: FaqJoinRow): Faq {
  return {
    id: row.id,
    categoryId: row.category_id,
    canonicalLanguage: row.canonical_language,
    status: row.status,
    sourceVersion: row.source_version,
    createdAt: row.created_at,
    question: row.question,
    answer: row.answer,
    language: row.language,
  };
}

/**
 * Lista FAQs publicados com a tradução canônica (approved) inline.
 * Se `language` for informado, tenta essa tradução; senão usa a canonical.
 *
 * `f.status = 'active'` é o MESMO filtro de `searchVectors` e
 * `findApprovedTranslation` — sem ele um rascunho aparece no menu de sugestões
 * (inclusive no `/api/public/faqs` anônimo) e o bot cai no fallback ao ser
 * perguntado exatamente o que ele próprio sugeriu.
 */
export async function findFaqs(
  tenantId: TenantId,
  language?: string,
): Promise<Faq[]> {
  const result = await query<FaqJoinRow>(
    `SELECT f.id,
            f.category_id,
            f.canonical_language,
            f.status,
            f.source_version,
            f.created_at,
            t.question,
            t.answer,
            t.language
       FROM faqs f
       JOIN faq_translations t
         ON t.faq_id = f.id
        AND t.language = COALESCE($2, f.canonical_language)
        AND t.status = 'approved'
      WHERE f.tenant_id = $1
        AND f.status = 'active'
      ORDER BY f.id DESC`,
    [tenantId, language ?? null],
  );
  return result.rows.map(mapJoinRow);
}

/**
 * Remove a FAQ e, por cascade, traduções e variações. Usado como compensação
 * quando a indexação falha depois do INSERT — ver `createFaq`.
 */
export async function deleteFaq(
  tenantId: TenantId,
  faqId: number,
): Promise<void> {
  await query(`DELETE FROM faqs WHERE id = $1 AND tenant_id = $2`, [
    faqId,
    tenantId,
  ]);
}

export interface FaqTranslation {
  faqId: number;
  language: string;
  question: string;
  answer: string;
}

/**
 * Tradução aprovada de um FAQ ativo — usada para responder verbatim
 * quando o usuário escolhe uma sugestão.
 *
 * O filtro por tenant é também a barreira de isolamento de `linkQuestionToFaq`:
 * pedir o `faqId` de outro tenant devolve `null`, que o serviço converte em
 * `FaqNotFoundError` → 404. Nada vaza, nem por existência.
 */
export async function findApprovedTranslation(
  tenantId: TenantId,
  faqId: number,
  language: string,
): Promise<FaqTranslation | null> {
  const result = await query<{
    faq_id: number;
    language: string;
    question: string;
    answer: string;
  }>(
    `SELECT t.faq_id, t.language, t.question, t.answer
       FROM faq_translations t
       JOIN faqs f
         ON f.id = t.faq_id
      WHERE f.tenant_id = $1
        AND t.faq_id = $2
        AND t.language = $3
        AND t.status = 'approved'
        AND f.status = 'active'`,
    [tenantId, faqId, language],
  );

  const row = result.rows[0];
  if (!row) return null;
  return {
    faqId: row.faq_id,
    language: row.language,
    question: row.question,
    answer: row.answer,
  };
}

/**
 * Cria a linha em `faqs` + a tradução canônica em `faq_translations`.
 * A tradução canônica sempre nasce com status 'approved'.
 */
export async function saveFaq(
  tenantId: TenantId,
  input: FaqInput,
): Promise<Faq> {
  const canonicalLanguage = input.canonicalLanguage ?? "pt-BR";

  const faqResult = await query<{
    id: number;
    category_id: number | null;
    canonical_language: string;
    status: FaqStatus;
    source_version: number;
    created_at: string;
  }>(
    `INSERT INTO faqs (tenant_id, category_id, canonical_language, status)
     VALUES ($1, $2, $3, $4)
     RETURNING id, category_id, canonical_language, status, source_version, created_at`,
    [
      tenantId,
      input.categoryId ?? null,
      canonicalLanguage,
      input.status ?? "active",
    ],
  );

  const faqRow = faqResult.rows[0];
  if (!faqRow) {
    throw new Error("Falha ao inserir FAQ");
  }

  await saveTranslation(tenantId, {
    faqId: faqRow.id,
    language: canonicalLanguage,
    question: input.question,
    answer: input.answer,
    status: "approved",
    sourceVersion: faqRow.source_version,
  });

  return {
    id: faqRow.id,
    categoryId: faqRow.category_id,
    canonicalLanguage: faqRow.canonical_language,
    status: faqRow.status,
    sourceVersion: faqRow.source_version,
    createdAt: faqRow.created_at,
    question: input.question,
    answer: input.answer,
    language: canonicalLanguage,
  };
}

/**
 * Upsert de tradução — sobrescreve se (faq_id, language) já existe.
 *
 * `faq_translations` não tem `tenant_id`: o escopo vem do INSERT ... SELECT
 * guardado em `faqs`. Um faq_id de outro tenant não casa o EXISTS e a operação
 * vira no-op, em vez de sobrescrever a resposta aprovada alheia.
 */
export async function saveTranslation(
  tenantId: TenantId,
  input: TranslationInput,
): Promise<void> {
  await query(
    `INSERT INTO faq_translations
       (faq_id, language, question, answer, status, source_version, updated_at)
     SELECT $1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP
      WHERE EXISTS (
        SELECT 1 FROM faqs f WHERE f.id = $1 AND f.tenant_id = $7
      )
     ON CONFLICT (faq_id, language) DO UPDATE
       SET question = EXCLUDED.question,
           answer = EXCLUDED.answer,
           status = EXCLUDED.status,
           source_version = EXCLUDED.source_version,
           updated_at = CURRENT_TIMESTAMP`,
    [
      input.faqId,
      input.language,
      input.question,
      input.answer,
      input.status ?? "draft",
      input.sourceVersion ?? 1,
      tenantId,
    ],
  );
}
