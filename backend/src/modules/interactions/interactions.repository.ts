import { query } from "../../config/db.js";

import type { TenantId } from "../tenants/tenant.types.js";

export type InteractionType =
  | "GREETING"
  | "IDENTITY"
  | "FAQ_ANSWERED"
  | "UNANSWERED_BUSINESS"
  | "OUT_OF_SCOPE";

export interface InteractionInput {
  sessionId: string;
  userQuery: string;
  matchedFaqId: number | null;
  similarityScore: number | null;
  wasAnswered: boolean;
  interactionType: InteractionType;
  userLanguage?: string;
  /** Cluster semântico da fila de curadoria. Só existe para não respondidas. */
  clusterId?: number | null;
}

export async function logInteraction(
  tenantId: TenantId,
  input: InteractionInput,
): Promise<void> {
  await query(
    `INSERT INTO interactions
       (tenant_id, session_id, user_query, matched_faq_id, similarity_score, was_answered, interaction_type, user_language, cluster_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      tenantId,
      input.sessionId,
      input.userQuery,
      input.matchedFaqId,
      input.similarityScore,
      input.wasAnswered,
      input.interactionType,
      input.userLanguage ?? "pt-BR",
      input.clusterId ?? null,
    ],
  );
}

/**
 * Marca interações pendentes como respondidas quando o texto normalizado da
 * pergunta bate com qualquer um dos `texts` fornecidos (canônica + variações +
 * pergunta original que gerou o rascunho). Retorna quantas linhas foram
 * atualizadas — útil para o feedback do curador.
 */
const ACCENTS_FROM = "áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ";
const ACCENTS_TO = "aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC";

function normalizeForMatch(text: string): string {
  let out = text.toLowerCase();
  for (let i = 0; i < ACCENTS_FROM.length; i += 1) {
    out = out.replaceAll(
      ACCENTS_FROM[i]!.toLowerCase(),
      ACCENTS_TO[i]!.toLowerCase(),
    );
  }
  return out
    .replace(/[!-/:-@[-`{-~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function markAnsweredByTexts(
  tenantId: TenantId,
  texts: string[],
  matchedFaqId: number,
): Promise<number> {
  const normalized = Array.from(
    new Set(texts.map(normalizeForMatch).filter((t) => t.length > 0)),
  );
  if (normalized.length === 0) return 0;

  // O `tenant_id = $3` aqui não é decoração. Este UPDATE casa por TEXTO
  // normalizado: sem o escopo, publicar "Aceitam Pix?" no tenant A fecharia
  // silenciosamente a mesma pergunta pendente no tenant B — e o curador de B
  // perderia o item da fila sem nunca ter respondido nada.
  const result = await query(
    `UPDATE interactions
        SET was_answered = TRUE,
            matched_faq_id = $1,
            interaction_type = 'FAQ_ANSWERED'
      WHERE tenant_id = $3
        AND was_answered = FALSE
        AND interaction_type = 'UNANSWERED_BUSINESS'
        AND trim(
              regexp_replace(
                regexp_replace(
                  lower(
                    translate(
                      user_query,
                      'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
                      'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'
                    )
                  ),
                  '[[:punct:]]+', '', 'g'
                ),
                '\\s+', ' ', 'g'
              )
            ) = ANY($2::text[])`,
    [matchedFaqId, normalized, tenantId],
  );

  return result.rowCount ?? 0;
}
