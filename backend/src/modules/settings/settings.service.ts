import { findBotSettings, saveBotSettings } from "./settings.repository.js";
import {
  BOT_GENDERS,
  BOT_PERSONALITIES,
  SUPPORTED_LANGUAGES,
  type BotGender,
  type BotPersonality,
  type BotSettings,
  type BotSettingsOptions,
} from "./settings.types.js";

import type { TenantId } from "../tenants/tenant.types.js";

export const MAX_BOT_NAME_CHARS = 60;

export const DEFAULT_BOT_SETTINGS: BotSettings = {
  name: "Assistente",
  personality: "friendly",
  gender: "neutral",
  languages: ["pt-BR"],
};

export type InvalidSettingsCode =
  | "name_required"
  | "name_too_long"
  | "unknown_personality"
  | "unknown_gender"
  | "languages_required"
  | "unsupported_language";

/** Rejeição de configuração — mapeada para 422 em `errorHandler`. */
export class InvalidSettingsError extends Error {
  readonly code: InvalidSettingsCode;
  readonly field: string;

  constructor(code: InvalidSettingsCode, field: string) {
    super(`Configuração inválida: ${code}`);
    this.name = "InvalidSettingsError";
    this.code = code;
    this.field = field;
  }
}

function isPersonality(value: unknown): value is BotPersonality {
  return BOT_PERSONALITIES.includes(value as BotPersonality);
}

function isGender(value: unknown): value is BotGender {
  return BOT_GENDERS.includes(value as BotGender);
}

/**
 * Valida a entrada da UI. Puro — não toca no banco, então serve tanto ao
 * endpoint quanto aos testes sem infra.
 */
export function parseBotSettings(
  input: unknown,
): Omit<BotSettings, "updatedAt"> {
  const raw = (input ?? {}) as Record<string, unknown>;

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name.length === 0) {
    throw new InvalidSettingsError("name_required", "name");
  }
  if (name.length > MAX_BOT_NAME_CHARS) {
    throw new InvalidSettingsError("name_too_long", "name");
  }

  if (!isPersonality(raw.personality)) {
    throw new InvalidSettingsError("unknown_personality", "personality");
  }
  if (!isGender(raw.gender)) {
    throw new InvalidSettingsError("unknown_gender", "gender");
  }

  const languages = Array.isArray(raw.languages)
    ? [
        ...new Set(
          raw.languages.filter((l): l is string => typeof l === "string"),
        ),
      ]
    : [];

  if (languages.length === 0) {
    throw new InvalidSettingsError("languages_required", "languages");
  }
  for (const language of languages) {
    if (!SUPPORTED_LANGUAGES.includes(language as never)) {
      throw new InvalidSettingsError("unsupported_language", "languages");
    }
  }

  return { name, personality: raw.personality, gender: raw.gender, languages };
}

/**
 * Substantivo com o gênero escolhido. "assistente" é comum de dois gêneros em
 * pt-BR, então o gênero aparece no artigo; neutro simplesmente não usa artigo.
 */
function roleNoun(gender: BotGender): string {
  switch (gender) {
    case "female":
      return "a assistente de FAQ";
    case "male":
      return "o assistente de FAQ";
    default:
      return "assistente virtual de FAQ";
  }
}

interface PersonaTemplate {
  greeting: (name: string, role: string) => string;
  /** "Quem é você?" — identidade vem de `bot_settings`, nunca de uma FAQ. */
  identity: (name: string, role: string) => string;
  /** Pergunta sem resposta na base — vai para a fila de curadoria. */
  fallback: string;
  /** Mensagem sem conteúdo pesquisável. */
  junk: string;
}

// Texto que o bot escreve por conta própria. Resposta de FAQ NUNCA passa por
// aqui — ela é devolvida verbatim como foi aprovada, sem prefixo de persona.
// A persona cobre saudação, identidade, fallback e junk; nada mais.
const PERSONA_TEMPLATES: Record<BotPersonality, PersonaTemplate> = {
  friendly: {
    greeting: (name, role) =>
      `Oi! Eu sou ${name}, ${role}. Pode perguntar à vontade — eu procuro a resposta na base de conhecimento.`,
    identity: (name, role) =>
      `Eu sou ${name}, ${role}. Respondo com base no que o time já cadastrou — pode perguntar!`,
    fallback:
      "Ainda não tenho essa resposta na base. Já registrei sua pergunta para o time cadastrar.",
    junk: "Não consegui entender. Pode reescrever com um pouco mais de detalhe?",
  },
  formal: {
    greeting: (name, role) =>
      `Olá. Sou ${name}, ${role}. Envie sua pergunta e consultarei a base de conhecimento.`,
    identity: (name, role) =>
      `Sou ${name}, ${role}. Atendo com base nas respostas aprovadas pela equipe.`,
    fallback:
      "No momento não há resposta cadastrada para essa pergunta. Ela foi registrada para análise da equipe.",
    junk: "Não foi possível compreender a mensagem. Por gentileza, reformule com mais detalhes.",
  },
  objective: {
    greeting: (name, role) => `Sou ${name}, ${role}. Faça sua pergunta.`,
    identity: (name, role) => `${name}, ${role}.`,
    fallback: "Sem resposta cadastrada. Pergunta registrada para análise.",
    junk: "Não entendi. Reformule com mais detalhes.",
  },
  technical: {
    greeting: (name, role) =>
      `Olá. Sou ${name}, ${role}. Descreva sua dúvida com o máximo de contexto para eu localizar a resposta na base.`,
    identity: (name, role) =>
      `Sou ${name}, ${role}. Respondo por busca semântica sobre a base aprovada — sem geração de texto.`,
    fallback:
      "Nenhuma resposta da base atingiu o limiar de confiança para essa pergunta. Ela foi registrada para curadoria.",
    junk: "Mensagem sem conteúdo suficiente para busca. Reescreva incluindo termos específicos da dúvida.",
  },
};

export interface PersonaTexts {
  greeting: string;
  identity: string;
  fallback: string;
  junk: string;
}

/** Textos autorais do bot derivados da persona. Determinístico, sem LLM. */
export function buildPersonaTexts(settings: BotSettings): PersonaTexts {
  const template = PERSONA_TEMPLATES[settings.personality];
  const name = settings.name.trim() || DEFAULT_BOT_SETTINGS.name;

  const role = roleNoun(settings.gender);

  return {
    greeting: template.greeting(name, role),
    identity: template.identity(name, role),
    fallback: template.fallback,
    junk: template.junk,
  };
}

export function settingsOptions(): BotSettingsOptions {
  return {
    personalities: BOT_PERSONALITIES,
    genders: BOT_GENDERS,
    languages: SUPPORTED_LANGUAGES,
  };
}

/**
 * Cache da configuração, uma entrada POR TENANT. A persona é lida em toda
 * saudação, identidade e fallback — não na resposta de FAQ, que não passa por
 * aqui. A linha muda por ação humana em `/admin/settings`, então um TTL curto +
 * invalidação na escrita mantém a leitura barata sem servir persona velha por
 * mais que alguns segundos.
 *
 * Sem varredura periódica: a expiração é preguiçosa, na leitura. Um
 * `setInterval` manteria o event loop vivo e travaria o teardown do vitest. O
 * Map é limitado pelo número de tenants, e a chave só existe depois de uma
 * consulta bem-sucedida — não é controlada por quem chama.
 */
const SETTINGS_CACHE_TTL_MS = 30_000;

interface SettingsCacheEntry {
  value: BotSettings;
  expiresAt: number;
}

const cache = new Map<TenantId, SettingsCacheEntry>();

/**
 * Descarta o cache. Sem argumento limpa tudo (usado pelos testes); com tenant,
 * só aquele.
 */
export function invalidateBotSettingsCache(tenantId?: TenantId): void {
  if (tenantId === undefined) {
    cache.clear();
  } else {
    cache.delete(tenantId);
  }
}

/** Configuração persistida, com defaults quando a linha ainda não existe. */
export async function getBotSettings(tenantId: TenantId): Promise<BotSettings> {
  const now = Date.now();
  const hit = cache.get(tenantId);
  if (hit !== undefined && hit.expiresAt > now) {
    return hit.value;
  }
  if (hit !== undefined) {
    cache.delete(tenantId);
  }

  const stored = await findBotSettings(tenantId);
  const value = stored ?? { ...DEFAULT_BOT_SETTINGS };
  cache.set(tenantId, { value, expiresAt: now + SETTINGS_CACHE_TTL_MS });
  return value;
}

export async function updateBotSettings(
  tenantId: TenantId,
  input: unknown,
): Promise<BotSettings> {
  const saved = await saveBotSettings(tenantId, parseBotSettings(input));
  cache.set(tenantId, {
    value: saved,
    expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
  });
  return saved;
}

/**
 * Textos da persona para o chat. Uma falha de leitura da configuração não pode
 * derrubar a conversa — cai no default e segue, porque a resposta ao usuário
 * não depende da persona estar disponível.
 */
export async function resolvePersonaTexts(
  tenantId: TenantId,
): Promise<PersonaTexts> {
  try {
    return buildPersonaTexts(await getBotSettings(tenantId));
  } catch (err) {
    console.error(
      "Falha ao carregar a persona do chatbot:",
      err instanceof Error ? err.message : String(err),
    );
    return buildPersonaTexts(DEFAULT_BOT_SETTINGS);
  }
}
