/**
 * Contrato da persona do chatbot.
 *
 * Persona NÃO altera resposta de FAQ: o hot path devolve texto aprovado
 * verbatim (ver `.claude/rules/faq-authoring.md`). Ela governa só o que o bot
 * fala por conta própria — saudação, identidade, fallback e entrada inválida.
 * Nem sequer um prefixo: uma abertura fixa em toda resposta soa robótica.
 */
export const BOT_PERSONALITIES = [
  "friendly",
  "formal",
  "objective",
  "technical",
] as const;

export type BotPersonality = (typeof BOT_PERSONALITIES)[number];

export const BOT_GENDERS = ["neutral", "female", "male"] as const;

export type BotGender = (typeof BOT_GENDERS)[number];

/**
 * Idiomas que o bot pode falar. Hoje só pt-BR está disponível — adicionar um
 * idioma é acrescentar o código aqui + as traduções em `faq_translations`.
 */
export const SUPPORTED_LANGUAGES = ["pt-BR"] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export interface BotSettings {
  name: string;
  personality: BotPersonality;
  gender: BotGender;
  languages: string[];
  updatedAt?: string | null;
}

export interface BotSettingsOptions {
  personalities: readonly BotPersonality[];
  genders: readonly BotGender[];
  languages: readonly SupportedLanguage[];
}
