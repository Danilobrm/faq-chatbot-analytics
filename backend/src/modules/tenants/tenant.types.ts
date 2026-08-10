/**
 * Identidade de tenant.
 *
 * O tipo é "marcado" (branded) de propósito: `TenantId` é atribuível a
 * `number`, mas um `number` cru NÃO é atribuível a `TenantId`. Isso transforma
 * a troca acidental de argumentos — `findClusterQuestions(clusterId, tenantId)`
 * em vez de `(tenantId, clusterId)` — em erro de compilação em vez de
 * vazamento silencioso entre tenants.
 */
declare const tenantBrand: unique symbol;

export type TenantId = number & { readonly [tenantBrand]: true };

/**
 * Único ponto de entrada do brand. Chamado só nas fronteiras de confiança:
 * verificação do JWT, resolução de slug e o script de seed.
 */
export function asTenantId(value: number): TenantId {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`tenant_id inválido: ${String(value)}`);
  }
  return value as TenantId;
}

export interface Tenant {
  id: TenantId;
  slug: string;
  name: string;
}

export type BotGender = "neutral" | "female" | "male";

/** Projeção pública — alimenta o seletor de chat em `/chat`, sem autenticação. */
export interface PublicTenant {
  slug: string;
  name: string;
  botName: string;
  /** Concordância gramatical na saudação ("a Nina" vs "o Nino"). */
  botGender: BotGender;
}
