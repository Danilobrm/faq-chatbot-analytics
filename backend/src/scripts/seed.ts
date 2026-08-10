import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { pool } from "../config/db.js";
import { runMigrations } from "../config/migrate.js";
import { hashPassword } from "../modules/auth/password.js";
import { indexFaq, listFaqs } from "../modules/faq/faq.service.js";
import { asTenantId } from "../modules/tenants/tenant.types.js";

import type { TenantId } from "../modules/tenants/tenant.types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SEED_PATH = resolve(__dirname, "../../db/seed.sql");

/** Senha dos admins de demonstração. Sobrescrevível para não virar padrão. */
const SEED_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "123456";

const SEED_ADMINS = [
  { email: "danilo@admin.com", tenantSlug: "acme-shop" },
  { email: "giulia@admin.com", tenantSlug: "clinica-vida" },
] as const;

async function applySeedSql(): Promise<void> {
  const sql = await readFile(SEED_PATH, "utf8");
  const client = await pool.connect();
  try {
    await client.query(sql);
    console.log("Seed SQL aplicado (seed.sql)");
  } finally {
    client.release();
  }
}

/**
 * Os administradores nascem aqui, e não no SQL, porque o hash é gerado pela
 * MESMA `hashPassword` que `verifyPassword` confere no login. Um literal
 * bcrypt congelado no .sql se descolaria em silêncio se o custo ou o algoritmo
 * mudasse — e o sintoma seria "senha certa recusada", sem causa aparente.
 */
async function seedAdmins(): Promise<void> {
  for (const admin of SEED_ADMINS) {
    const hash = await hashPassword(SEED_PASSWORD);
    await pool.query(
      `INSERT INTO users (tenant_id, email, password_hash, role)
       SELECT t.id, $1, $2, 'admin' FROM tenants t WHERE t.slug = $3
       ON CONFLICT (email) DO UPDATE
          SET password_hash = EXCLUDED.password_hash,
              tenant_id     = EXCLUDED.tenant_id,
              updated_at    = CURRENT_TIMESTAMP`,
      [admin.email, hash, admin.tenantSlug],
    );
    console.log(`  ✓ admin ${admin.email} → ${admin.tenantSlug}`);
  }
}

async function findSeedTenants(): Promise<
  { id: TenantId; slug: string }[]
> {
  const result = await pool.query<{ id: number; slug: string }>(
    `SELECT id, slug FROM tenants WHERE slug = ANY($1::text[]) ORDER BY id`,
    [SEED_ADMINS.map((admin) => admin.tenantSlug)],
  );
  return result.rows.map((row) => ({
    id: asTenantId(row.id),
    slug: row.slug,
  }));
}

async function indexSeededFaqs(): Promise<void> {
  for (const tenant of await findSeedTenants()) {
    const faqs = await listFaqs(tenant.id);
    console.log(
      `Indexando ${faqs.length} FAQs de "${tenant.slug}" no pgvector via Ollama...`,
    );
    for (const faq of faqs) {
      await indexFaq(tenant.id, faq.id, faq.language, faq.question, []);
      console.log(`  ✓ [${tenant.slug}] FAQ #${faq.id}: ${faq.question}`);
    }
  }
}

async function main(): Promise<void> {
  await runMigrations();
  await applySeedSql();
  await seedAdmins();
  await indexSeededFaqs();
  console.log("Seed concluído.");
  console.log(
    `Logins: ${SEED_ADMINS.map((a) => a.email).join(", ")} — senha: ${SEED_PASSWORD}`,
  );
}

main()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error("Falha ao aplicar seed:", err);
    await pool.end();
    process.exit(1);
  });
