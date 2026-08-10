import { query } from "../../config/db.js";

import { asTenantId } from "./tenant.types.js";

import type {
  BotGender,
  PublicTenant,
  Tenant,
  TenantId,
} from "./tenant.types.js";

interface TenantRow {
  id: number;
  slug: string;
  name: string;
}

interface PublicTenantRow {
  slug: string;
  name: string;
  bot_name: string;
  bot_gender: string;
}

function toBotGender(value: string): BotGender {
  return value === "female" || value === "male" ? value : "neutral";
}

function toTenant(row: TenantRow): Tenant {
  return { id: asTenantId(row.id), slug: row.slug, name: row.name };
}

export async function findTenantBySlug(slug: string): Promise<Tenant | null> {
  const result = await query<TenantRow>(
    `SELECT id, slug, name FROM tenants WHERE slug = $1`,
    [slug],
  );

  const row = result.rows[0];
  return row ? toTenant(row) : null;
}

export async function findTenantById(
  tenantId: TenantId,
): Promise<Tenant | null> {
  const result = await query<TenantRow>(
    `SELECT id, slug, name FROM tenants WHERE id = $1`,
    [tenantId],
  );

  const row = result.rows[0];
  return row ? toTenant(row) : null;
}

/**
 * Lista para o seletor público. LEFT JOIN + COALESCE porque um tenant recém
 * criado ainda não tem linha em `bot_settings` — ele precisa aparecer mesmo
 * assim, com o nome padrão do bot.
 */
export async function findPublicTenants(): Promise<PublicTenant[]> {
  const result = await query<PublicTenantRow>(
    `SELECT t.slug,
            t.name,
            COALESCE(b.name, 'Assistente') AS bot_name,
            COALESCE(b.gender, 'neutral')  AS bot_gender
       FROM tenants t
       LEFT JOIN bot_settings b ON b.tenant_id = t.id
      ORDER BY t.name ASC`,
  );

  return result.rows.map((row) => ({
    slug: row.slug,
    name: row.name,
    botName: row.bot_name,
    botGender: toBotGender(row.bot_gender),
  }));
}
