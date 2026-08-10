import { UnauthorizedError } from "../../modules/auth/auth.errors.js";
import { generateChatReply } from "../../modules/ai/llm.js";
import { resolveTenantBySlug } from "../../modules/tenants/tenant.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";

import type { ChatRequestBody } from "../../modules/ai/llm.js";

/**
 * O chat tem duas portas de entrada com níveis de confiança diferentes, e a
 * resolução do tenant mora aqui — não num middleware — porque o resultado é
 * argumento do serviço, não metadado da requisição.
 */
export const sendChatMessage = asyncHandler(async (req, res) => {
  const body = (req.body ?? {}) as ChatRequestBody;

  // 1) TOKEN VENCE SLUG. Um admin autenticado nunca opera por slug de URL: se
  //    ele abrir /chat/outra-empresa, o bearer não pode deixá-lo escrever na
  //    base alheia. O `tenantSlug` do corpo é ignorado por completo aqui.
  if (req.auth) {
    res.json(await generateChatReply(req.auth.tenantId, body));
    return;
  }

  // 2) `mode: "admin"` sem token é 401. Sem esta linha, qualquer visitante
  //    mandaria `{ mode: "admin", tenantSlug: "..." }` e desligaria
  //    `logInteraction` + `assignCluster` — as perguntas sumiriam do dashboard
  //    e nunca chegariam à fila de curadoria.
  if (body.mode === "admin") {
    throw new UnauthorizedError("missing_token");
  }

  // 3) Slug ausente, malformado ou inexistente caem todos em
  //    `TenantNotFoundError` → 404. São a mesma situação para quem usa.
  const tenant = await resolveTenantBySlug(body.tenantSlug);
  res.json(await generateChatReply(tenant.id, body));
});
