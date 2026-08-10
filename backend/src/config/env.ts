const databaseUrlFromParts =
  `postgresql://${process.env.PGUSER || "postgres"}:${process.env.PGPASSWORD || "postgrespassword"}` +
  `@${process.env.PGHOST || "localhost"}:${process.env.PGPORT || "5432"}/${process.env.PGDATABASE || "faq_db"}`;

/**
 * Segredo de desenvolvimento. Existe para que `npm run dev` e os testes
 * funcionem sem `.env`, e é explicitamente rejeitado em produção por
 * `assertProductionSecrets()`.
 */
export const DEV_JWT_SECRET = "dev-insecure-jwt-secret-change-me-please";

/** Tamanho mínimo exigido do segredo em produção (HS256). */
export const MIN_JWT_SECRET_LENGTH = 32;

export interface Env {
  nodeEnv: string;
  port: number;
  corsOrigin: string;
  databaseUrl: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  ollamaEmbedModel: string;
  ollamaTimeoutMs: number;
  /**
   * Timeout do embedding — a ÚNICA chamada ao Ollama no hot path do chat.
   * Separado de `ollamaTimeoutMs` (que serve ao modelo de chat da curadoria,
   * onde esperar minutos é aceitável): um visitante não espera 5 min por uma
   * bolha de resposta, e o socket fica preso no Express enquanto isso.
   */
  ollamaEmbedTimeoutMs: number;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
}

export const env: Env = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT || 3000),
  corsOrigin: process.env.CORS_ORIGIN || "*",
  databaseUrl: process.env.DATABASE_URL || databaseUrlFromParts,
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434",
  ollamaModel: process.env.OLLAMA_MODEL || "llama3.2",
  ollamaEmbedModel: process.env.OLLAMA_EMBED_MODEL || "nomic-embed-text",
  ollamaTimeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS || 300000),
  ollamaEmbedTimeoutMs: Number(process.env.OLLAMA_EMBED_TIMEOUT_MS || 15000),
  jwtSecret: process.env.JWT_SECRET || DEV_JWT_SECRET,
  jwtExpiresInSeconds: Number(process.env.JWT_EXPIRES_IN_SECONDS || 8 * 60 * 60),
};

/**
 * Falha alto no boot quando produção sobe com segredo de desenvolvimento.
 *
 * É função, e não `throw` no topo do módulo, de propósito: `env.ts` é dado puro
 * importado por dezenas de arquivos (inclusive testes), e um throw no import
 * viraria mina terrestre. `src/index.ts` chama isto antes de subir o servidor.
 */
export function assertProductionSecrets(): void {
  if (env.nodeEnv !== "production") return;

  if (!process.env.JWT_SECRET || env.jwtSecret === DEV_JWT_SECRET) {
    throw new Error(
      "JWT_SECRET é obrigatório em produção — o valor de desenvolvimento é público.",
    );
  }
  if (env.jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET precisa de pelo menos ${MIN_JWT_SECRET_LENGTH} caracteres.`,
    );
  }
}
