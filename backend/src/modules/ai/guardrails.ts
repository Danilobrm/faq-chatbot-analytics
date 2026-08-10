export type Intent = "greeting" | "faq_query";

export interface IntentResult {
  intent: Intent;
  cannedReply?: string;
}

const GREETING_TERMS = [
  "oi",
  "ola",
  "opa",
  "eae",
  "e ai",
  "hey",
  "hello",
  "hi",
  "bom dia",
  "boa tarde",
  "boa noite",
  "tudo bem",
  "tudo bem com voce",
  "tudo bom",
  "como vai",
  "como voce esta",
  "como esta",
  "como vai voce",
  "beleza",
  "de boa",
  "obrigado",
  "obrigada",
  "valeu",
  "vlw",
  "tchau",
  "ate mais",
  "ate logo",
  "falou",
];

const GREETING_FILLER = new Set([
  "voce",
  "vc",
  "tu",
  "te",
  "ai",
  "cara",
  "amigo",
  "amiga",
  "moco",
  "moca",
  "gente",
  "pessoal",
  "sim",
  "nao",
  "ok",
  "beleza",
  "e",
  "por",
  "com",
  "de",
  "a",
  "o",
]);

const CANNED_GREETING_REPLY =
  "Olá! Sou o assistente de FAQ. Faça sua pergunta e vou buscar na base de conhecimento.";

// Pontuação vira espaço em QUALQUER posição, não só no fim: "Oi, tudo bem?"
// precisa normalizar para "oi tudo bem", senão o token residual "bem?" (ou
// "oi,") sobrevive ao `stripGreetingTerms` e a saudação é classificada como
// pergunta de negócio — abrindo cluster na fila que nenhuma FAQ fecha.
function normalize(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function shouldBlockMessage(message: unknown): boolean {
  return typeof message !== "string" || message.trim().length === 0;
}

function stripGreetingTerms(normalized: string): string {
  let out = ` ${normalized} `;
  const ordered = [...GREETING_TERMS].sort((a, b) => b.length - a.length);
  for (const term of ordered) {
    out = out.replaceAll(` ${term} `, " ");
  }
  return out.trim().replace(/\s+/g, " ");
}

function residualContent(normalized: string): string[] {
  const stripped = stripGreetingTerms(normalized);
  if (!stripped) return [];
  return stripped
    .split(" ")
    .filter((w) => w.length >= 2 && !GREETING_FILLER.has(w));
}

export function classifyIntent(message: string): IntentResult {
  const normalized = normalize(message);

  if (normalized.length === 0) {
    return { intent: "faq_query" };
  }

  const residual = residualContent(normalized);

  if (residual.length === 0) {
    const touchedGreeting = stripGreetingTerms(normalized) !== normalized;
    if (touchedGreeting) {
      return { intent: "greeting", cannedReply: CANNED_GREETING_REPLY };
    }
  }

  return { intent: "faq_query" };
}

const NON_FAQ_TERMS = new Set([
  "beleza",
  "blz",
  "tmj",
  "kkk",
  "kkkk",
  "kkkkk",
  "rsrs",
  "rsrsrs",
  "haha",
  "hahaha",
  "hehe",
  "teste",
  "test",
  "testando",
  "aleatorio",
  "qualquer coisa",
  "sla",
  "nada",
  "nao sei",
  "sei la",
  "tanto faz",
  "whatever",
]);

const EMOJI_ONLY = /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\s]+$/u;

const CONTENT_STOPWORDS = new Set([
  "a",
  "o",
  "as",
  "os",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "no",
  "na",
  "nos",
  "nas",
  "para",
  "pra",
  "por",
  "com",
  "sem",
  "que",
  "se",
  "um",
  "uma",
  "uns",
  "umas",
  "eu",
  "voce",
  "tu",
  "ele",
  "ela",
  "nos",
  "vos",
  "meu",
  "sua",
  "seu",
  "the",
  "of",
  "and",
  "to",
  "in",
  "on",
  "for",
  "is",
  "are",
  "you",
]);

export type TrainableRejectionCode =
  | "question_is_greeting"
  | "question_not_faq"
  | "answer_not_faq"
  | "emoji_only"
  | "no_content";

export interface TrainableRejection {
  ok: false;
  code: TrainableRejectionCode;
}

export interface TrainableAccepted {
  ok: true;
}

export type TrainableResult = TrainableAccepted | TrainableRejection;

function isJunk(normalized: string): boolean {
  if (NON_FAQ_TERMS.has(normalized)) return true;
  const stripped = normalized.replace(/[^a-z0-9\s]/g, "").trim();
  return NON_FAQ_TERMS.has(stripped);
}

function contentTokens(text: string): string[] {
  return normalize(text)
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((w) => w.length >= 2 && !CONTENT_STOPWORDS.has(w));
}

export function isFaqTrainable(
  question: string,
  rawAnswer: string,
): TrainableResult {
  const q = (question ?? "").trim();
  const a = (rawAnswer ?? "").trim();

  if (EMOJI_ONLY.test(q) || EMOJI_ONLY.test(a)) {
    return { ok: false, code: "emoji_only" };
  }

  const qNormalized = normalize(q);
  const aNormalized = normalize(a);

  if (classifyIntent(q).intent === "greeting") {
    return { ok: false, code: "question_is_greeting" };
  }
  if (isJunk(qNormalized)) {
    return { ok: false, code: "question_not_faq" };
  }

  if (isJunk(aNormalized) || classifyIntent(a).intent === "greeting") {
    return { ok: false, code: "answer_not_faq" };
  }

  if (contentTokens(q).length === 0 || contentTokens(a).length === 0) {
    return { ok: false, code: "no_content" };
  }

  return { ok: true };
}

export { contentTokens as extractContentTokens };

// ---------------------------------------------------------------------------
// Padrão editorial de resposta (curadoria)
//
// Resposta monolítica é o que faz o retrieval parecer "engessado": uma FAQ que
// cobre 5 subtemas devolve os 5 quando o usuário queria 1. Isso NÃO é problema
// de entrega, é de granularidade — e se resolve dividindo a FAQ, não gerando
// texto novo em runtime.
//
// Estas checagens são AVISOS de curadoria, nunca bloqueio: seguem a regra de
// guardrails ("retornam, não lançam"), e quem decide o que fazer é o curador.
// ---------------------------------------------------------------------------

export type AnswerShapeCode =
  "answer_too_long" | "answer_multi_topic" | "answer_unstructured_steps";

export interface AnswerShapeResult {
  ok: boolean;
  warnings: AnswerShapeCode[];
}

export const MAX_ANSWER_CHARS = 600;
export const MAX_ANSWER_SENTENCES = 5;
/** Abaixo disso, mudança de assunto é conectivo de tom, não outro subtema. */
export const MIN_MULTI_TOPIC_CHARS = 300;
export const MIN_TOPIC_SHIFTS = 2;
export const MIN_EMBEDDED_QUESTIONS = 2;
export const MIN_UNSTRUCTURED_STEPS = 3;

// Marcadores de troca de assunto — sinal de que a resposta cobre mais de uma
// pergunta e deveria virar duas FAQs.
const TOPIC_SHIFT_MARKERS = [
  "ja para",
  "ja no caso",
  "ja se",
  "por outro lado",
  "no caso de",
  "caso contrario",
  "se preferir",
  "se voce preferir",
  "outra opcao",
  "outro caso",
  "em contrapartida",
  "fora isso",
  "quanto a",
];

// Marcadores de sequência — três ou mais em texto corrido pedem lista.
const STEP_MARKERS = [
  "primeiro",
  "primeiramente",
  "depois",
  "em seguida",
  "na sequencia",
  "logo apos",
  "por fim",
  "por ultimo",
  "finalmente",
];

const BULLET_LINE = /(?:^|\n)\s*(?:[-*•‣]|\d+[.)])\s+/;

// Pontuação vira espaço para que marcadores casem mesmo colados a vírgula
// ("por outro lado, ..."). Contagem de frases e de "?" usa o texto cru.
function normalizeForShape(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countSentences(text: string): number {
  return text
    .split(/[.!?]+(?:\s|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0).length;
}

function countMarkers(normalized: string, markers: string[]): number {
  const padded = ` ${normalized} `;
  let total = 0;
  for (const marker of markers) {
    total += padded.split(` ${marker} `).length - 1;
  }
  return total;
}

/**
 * Diagnóstico editorial de uma resposta de FAQ. Retorna avisos acionáveis
 * para o curador — não rejeita nada.
 */
export function analyzeAnswerShape(answer: string): AnswerShapeResult {
  const raw = (answer ?? "").trim();
  const warnings: AnswerShapeCode[] = [];
  if (raw.length === 0) return { ok: true, warnings };

  const normalized = normalizeForShape(raw);

  if (
    raw.length > MAX_ANSWER_CHARS ||
    countSentences(raw) > MAX_ANSWER_SENTENCES
  ) {
    warnings.push("answer_too_long");
  }

  const embeddedQuestions = (raw.match(/\?/g) ?? []).length;
  const topicShifts = countMarkers(normalized, TOPIC_SHIFT_MARKERS);
  if (
    embeddedQuestions >= MIN_EMBEDDED_QUESTIONS ||
    (topicShifts >= MIN_TOPIC_SHIFTS && raw.length >= MIN_MULTI_TOPIC_CHARS)
  ) {
    warnings.push("answer_multi_topic");
  }

  const hasList = BULLET_LINE.test(raw);
  if (
    !hasList &&
    countMarkers(normalized, STEP_MARKERS) >= MIN_UNSTRUCTURED_STEPS
  ) {
    warnings.push("answer_unstructured_steps");
  }

  return { ok: warnings.length === 0, warnings };
}

// ---------------------------------------------------------------------------
// Identidade do bot
//
// "Qual seu nome?" é sobre o bot, não sobre o negócio: a resposta vem de
// `bot_settings` (ver `modules/settings`), nunca de uma FAQ — uma FAQ com o
// nome dentro fica stale no instante em que o nome muda em /admin/settings.
//
// Padrões deliberadamente estreitos: exigem pronome de 2ª pessoa ou o próprio
// substantivo "bot/assistente/chatbot". "Qual o nome do sistema?" e "Qual seu
// horário?" TÊM que continuar caindo no retrieval.
// ---------------------------------------------------------------------------
const IDENTITY_PATTERNS = [
  /\bqual (?:e |eh )?(?:o )?(?:seu|teu) nome\b/,
  /\bcomo (?:voce |vc |tu )?se chama\b/,
  /\bquem (?:e|eh) (?:voce|vc|tu)\b/,
  /\bqual (?:e )?(?:o |a )?(?:nome|seu nome) (?:do|da) (?:bot|robo|assistente|chatbot)\b/,
  /\b(?:voce|vc) (?:e|eh) (?:um|uma) (?:bot|robo|robot|ia|inteligencia artificial|maquina|humano|pessoa)\b/,
  /\bseu nome (?:e|eh) qual\b/,
];

function isIdentityQuestion(normalized: string): boolean {
  return IDENTITY_PATTERNS.some((pattern) => pattern.test(normalized));
}

export type MessageQuality = "meaningful" | "junk" | "greeting" | "identity";

export interface MessageQualityResult {
  kind: MessageQuality;
  reason?:
    | "greeting"
    | "identity"
    | "emoji_only"
    | "no_content"
    | "blocklist"
    | "too_short";
  cannedReply?: string;
}

const MIN_MEANINGFUL_CHARS = 3;

export function classifyMessage(message: string): MessageQualityResult {
  const raw = (message ?? "").trim();
  if (raw.length === 0) {
    return { kind: "junk", reason: "no_content" };
  }
  if (EMOJI_ONLY.test(raw)) {
    return { kind: "junk", reason: "emoji_only" };
  }

  // Greeting antes de too_short: "oi"/"hi" têm 2 chars mas são saudações
  // válidas que devem receber canned reply, não fallback de junk.
  const intent = classifyIntent(raw);
  if (intent.intent === "greeting") {
    return {
      kind: "greeting",
      reason: "greeting",
      cannedReply: intent.cannedReply,
    };
  }

  // Depois de greeting ("tudo bem, qual seu nome?" é identidade, não saudação)
  // e antes de junk/retrieval — a resposta sai de bot_settings sem embedding.
  if (isIdentityQuestion(normalize(raw))) {
    return { kind: "identity", reason: "identity" };
  }

  if (raw.length < MIN_MEANINGFUL_CHARS) {
    return { kind: "junk", reason: "too_short" };
  }

  const normalized = normalize(raw);
  if (isJunk(normalized)) {
    return { kind: "junk", reason: "blocklist" };
  }

  if (contentTokens(raw).length === 0) {
    return { kind: "junk", reason: "no_content" };
  }

  return { kind: "meaningful" };
}
