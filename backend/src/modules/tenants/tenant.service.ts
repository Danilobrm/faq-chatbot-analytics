import {
  findPublicTenants,
  findTenantBySlug,
} from "./tenant.repository.js";

import type { PublicTenant, Tenant } from "./tenant.types.js";

/**
 * Slug inexistente, ausente ou malformado. Mapeado para 404 no `errorHandler`.
 * Os três casos são a mesma situação para quem usa: "este endereço não aponta
 * para nenhum bot" — e o frontend renderiza a mesma tela.
 */
export class TenantNotFoundError extends Error {
  readonly slug: string | null;

  constructor(slug: string | null) {
    super(`Tenant não encontrado: ${slug ?? "(vazio)"}`);
    this.name = "TenantNotFoundError";
    this.slug = slug;
  }
}

/** Formato de slug aceito. Rejeitado antes de tocar no banco. */
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

/**
 * `POST /api/chat` é o endpoint mais quente e resolve o tenant a cada mensagem.
 * Sem cache, cada uma custa um SELECT extra. TTL curto porque tenant muda ainda
 * menos que persona.
 */
const TENANT_CACHE_TTL_MS = 60_000;

interface CacheEntry {
  value: Tenant;
  expiresAt: number;
}

/**
 * Cache SÓ POSITIVO. A chave vem do corpo da requisição, ou seja, é controlada
 * por quem chama: cachear miss deixaria qualquer visitante crescer o Map sem
 * limite. Cacheando só acerto, o tamanho fica preso ao número real de tenants.
 */
const cache = new Map<string, CacheEntry>();

/** Descarta o cache. Sem argumento limpa tudo; usado pelos testes. */
export function invalidateTenantCache(slug?: string): void {
  if (slug === undefined) {
    cache.clear();
  } else {
    cache.delete(slug);
  }
}

/** Resolve o slug público para um tenant. Lança `TenantNotFoundError`. */
export async function resolveTenantBySlug(
  slug: string | null | undefined,
): Promise<Tenant> {
  const normalized = typeof slug === "string" ? slug.trim().toLowerCase() : "";

  if (normalized === "" || !SLUG_PATTERN.test(normalized)) {
    throw new TenantNotFoundError(slug ?? null);
  }

  const now = Date.now();
  const hit = cache.get(normalized);
  if (hit !== undefined && hit.expiresAt > now) {
    return hit.value;
  }
  if (hit !== undefined) {
    cache.delete(normalized);
  }

  const tenant = await findTenantBySlug(normalized);
  if (tenant === null) {
    throw new TenantNotFoundError(normalized);
  }

  cache.set(normalized, { value: tenant, expiresAt: now + TENANT_CACHE_TTL_MS });
  return tenant;
}

export async function listPublicTenants(): Promise<PublicTenant[]> {
  return findPublicTenants();
}
