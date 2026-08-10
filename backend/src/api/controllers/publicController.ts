import { listFaqs } from "../../modules/faq/faq.service.js";
import {
  listPublicTenants,
  resolveTenantBySlug,
} from "../../modules/tenants/tenant.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";

/** Alimenta o seletor em `/chat`. Só slug, nome e nome do bot — nada interno. */
export const getTenants = asyncHandler(async (_req, res) => {
  res.json({ items: await listPublicTenants() });
});

/** Confirma que o slug existe e devolve os dados de exibição do chat. */
export const getTenant = asyncHandler(async (req, res) => {
  const tenants = await listPublicTenants();
  const slug = String(req.params.slug ?? "");
  // Resolve primeiro (valida formato + existência) para que slug desconhecido
  // vire 404 com `code: tenant_not_found`, e não um 200 com corpo vazio.
  await resolveTenantBySlug(slug);

  const tenant = tenants.find((item) => item.slug === slug.toLowerCase());
  res.json(tenant);
});

/**
 * FAQs publicadas de um tenant, sem autenticação.
 *
 * Existe porque o chat público monta o menu de `/` a partir das perguntas
 * publicadas: `GET /api/faqs` passou a exigir token, então sem esta rota o
 * visitante ficaria sem sugestão nenhuma.
 */
export const getPublicFaqs = asyncHandler(async (req, res) => {
  const tenant = await resolveTenantBySlug(
    typeof req.query.tenantSlug === "string" ? req.query.tenantSlug : null,
  );
  res.json({ items: await listFaqs(tenant.id) });
});
