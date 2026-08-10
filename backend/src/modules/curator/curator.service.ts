import { newStemmer } from "snowball-stemmers";

import { createChatLlm } from "../ai/ollama-client.js";
import {
  analyzeAnswerShape,
  extractContentTokens,
  isFaqTrainable,
  type AnswerShapeCode,
  type TrainableRejectionCode,
} from "../ai/guardrails.js";
import { InvalidInputError } from "../errors/invalidInput.error.js";
import { createFaq, FaqNotFoundError } from "../faq/faq.service.js";
import {
  findApprovedTranslation,
  type Faq,
} from "../faq/faq.repository.js";
import { markAnsweredByTexts } from "../interactions/interactions.repository.js";
import { reconcileClusters } from "../unanswered/unanswered.service.js";
import { embedDocument, embedQuery } from "../ai/retrieval/embeddings.js";
import {
  insertVariation,
  searchVectors,
} from "../ai/retrieval/vector-store.js";

import {
  findPendingQuestions,
  type PendingQuestion,
} from "./curator.repository.js";

import type { TenantId } from "../tenants/tenant.types.js";

export interface DraftFaqInput {
  question: string;
  rawAnswer: string;
  language?: string;
}

export interface SimilarFaq {
  faqId: number;
  question: string;
  similarity: number;
}

export interface FaqDraft {
  question: string;
  answer: string;
  variations: string[];
  language: string;
  similar: SimilarFaq[];
  /** Avisos editoriais (resposta longa / multi-tema). Nunca bloqueiam. */
  warnings: AnswerShapeCode[];
}

export interface ApproveDraftInput {
  question: string;
  answer: string;
  variations?: string[];
  language?: string;
  categoryId?: number | null;
  originalQuestion?: string;
}

export interface ApprovedFaqResult {
  faq: Faq;
  resolvedInteractions: number;
  /** Perguntas reais promovidas a variação indexada pela reconciliação. */
  promotedVariations: number;
}

export type DraftRejectionCode =
  | TrainableRejectionCode
  | "llm_rejected"
  | "llm_invalid_json"
  | "answer_not_grounded"
  | "answer_hallucinated";

export class DraftRejectedError extends Error {
  readonly code: DraftRejectionCode;
  readonly reason: string;

  constructor(code: DraftRejectionCode, reason: string) {
    super(`draft_rejected:${code}`);
    this.name = "DraftRejectedError";
    this.code = code;
    this.reason = reason;
  }
}

// Threshold bem folgado — modelo pequeno (llama3.2) tende a incluir
// conectivos, pronomes ou repetir termos da pergunta que não existem no
// raw. O bloqueio duro contra alucinação real vem do check de hard entities
// (URLs, e-mails, números) — que continua sendo verbatim.
const MIN_ANSWER_GROUNDEDNESS = 0.35;
// Acima disso, a pergunta canônica do rascunho provavelmente já existe
// como FAQ — o curador deve vincular em vez de criar duplicata.
const DUPLICATE_SIMILARITY = 0.85;
// Também mais folgado — resposta polida pode virar 2-3x o tamanho do raw
// quando o especialista escreveu no telegrama e a IA formatou em passo-a-
// passo. Alucinação de fato é pega pela coverage / hard entities.
const ANSWER_LENGTH_BASE = 480;
const ANSWER_LENGTH_MULTIPLIER = 10;

// Conectivos que a IA adiciona por tom. Não contam contra o grounding
// da resposta polida (evita punir polimento legítimo).
const POLISH_CONNECTORS = new Set([
  "portanto",
  "assim",
  "entao",
  "logo",
  "pois",
  "tambem",
  "alias",
  "ademais",
  "ainda",
  "contudo",
  "entretanto",
  "porem",
  "todavia",
  "alem",
  "disso",
  "entanto",
  "apenas",
  "tao",
  "muito",
  "bem",
  "ja",
  "cada",
  "todo",
  "toda",
  "todos",
  "todas",
  "sempre",
  "mesmo",
  "proprio",
  "propria",
  "favor",
  "gentileza",
]);

const URL_REGEX =
  /(?:https?:\/\/[^\s]+|www\.[^\s]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s]*)?)/gi;
const EMAIL_REGEX = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;
const NUMBER_REGEX = /\b\d[\d.,:/-]*\b/g;

function stripTrailingPunct(s: string): string {
  return s.replace(/[.,;:!?]+$/g, "");
}

function isMeaningfulToken(token: string): boolean {
  return /[a-z0-9]/i.test(token);
}

// Fatos que devem sobreviver verbatim: URLs, e-mails e números
// significativos (≥ 2 dígitos ou com pontuação — evita exigir "3" literal
// quando a IA pode legitimamente escrever "três").
function extractHardEntities(text: string): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();
  for (const m of lower.matchAll(URL_REGEX)) {
    found.add(stripTrailingPunct(m[0]));
  }
  for (const m of lower.matchAll(EMAIL_REGEX)) {
    found.add(stripTrailingPunct(m[0]));
  }
  for (const m of lower.matchAll(NUMBER_REGEX)) {
    const n = stripTrailingPunct(m[0]);
    if (n.length >= 2 || /[.,:/-]/.test(n)) {
      found.add(n);
    }
  }
  return [...found].filter(Boolean);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsEntity(text: string, entity: string): boolean {
  const rx = new RegExp(
    `(?:^|[^a-z0-9])${escapeRegex(entity)}(?:$|[^a-z0-9])`,
    "i",
  );
  return rx.test(text);
}

// Stemmer pt-BR via algoritmo Snowball (Porter para português).
// Cobre morfologia completa: infinitivo/imperativo, particípio, gerúndio,
// plural, gênero, derivações (-mente, -idade, -oso, -ista, etc.).
const ptStemmer = newStemmer("portuguese");

// Snowball pt não normaliza a alternância ortográfica que preserva o som
// duro em conjugações verbais: clicar↔clique, chegar↔chegue, ficar↔fique.
// Aplicamos essa normalização depois para alinhar os pares.
function stem(token: string): string {
  const s = ptStemmer.stem(token);
  return s.replace(/qu$/, "c").replace(/gu$/, "g");
}

function coverage(needles: string[], haystack: string[]): number {
  if (needles.length === 0) return 1;
  const haySet = new Set(haystack);
  const hayStems = new Set(haystack.map(stem));
  let matched = 0;
  for (const n of needles) {
    if (haySet.has(n) || hayStems.has(stem(n))) matched += 1;
  }
  return matched / needles.length;
}

function normalizeQuestionShape(text: string): string {
  const trimmed = text.trim().replace(/[.!]+$/g, "");
  if (!trimmed) return "";
  return /[?]$/.test(trimmed) ? trimmed : `${trimmed}?`;
}

function isAnswerShaped(
  variation: string,
  questionTokens: string[],
  answerTokens: string[],
): boolean {
  const varTokens = extractContentTokens(variation);
  if (varTokens.length === 0) return true;
  const vsQuestion = coverage(varTokens, questionTokens);
  const vsAnswer = coverage(varTokens, answerTokens);
  return vsAnswer > vsQuestion && vsAnswer >= 0.6;
}

function sanitizeVariations(
  rawVariations: string[],
  canonicalQuestion: string,
  answer: string,
): string[] {
  const questionTokens = extractContentTokens(canonicalQuestion);
  const answerTokens = extractContentTokens(answer);
  const canonicalNormalized = canonicalQuestion.trim().toLowerCase();

  const seen = new Set<string>([canonicalNormalized]);
  const out: string[] = [];

  for (const raw of rawVariations) {
    const shaped = normalizeQuestionShape(raw);
    if (!shaped) continue;
    const key = shaped.toLowerCase();
    if (seen.has(key)) continue;
    if (isAnswerShaped(shaped, questionTokens, answerTokens)) continue;
    if (extractContentTokens(shaped).length === 0) continue;
    seen.add(key);
    out.push(shaped);
  }

  return out;
}

function stringifyContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          return String((part as { text: unknown }).text ?? "");
        }
        return "";
      })
      .join("");
  }
  return String(content ?? "");
}

function buildDraftPrompt(question: string, rawAnswer: string): string {
  return [
    "You are the curator of the company's official FAQ base.",
    "From the user question and the raw expert answer, produce a FAQ entry",
    "ready to be published.",
    "",
    "All output text (question, answer, variations, rejection reason) MUST",
    "be written in Brazilian Portuguese (pt-BR).",
    "",
    "HARD RULES:",
    "- A SHORT or MESSY raw answer is EXPECTED. Your job is to rewrite it",
    "  in a professional tone, preserving the facts given by the expert.",
    "  Good example: question 'Aceitam Pix?' + raw answer 'sim' →",
    "  answer: 'Sim, aceitamos Pix como forma de pagamento.'",
    "  Good example: question 'Posso trocar por outro modelo maior?' +",
    "  raw answer 'pode' → answer: 'Sim, você pode trocar por outro modelo",
    "  maior.'",
    "- STAY CLOSE to the raw answer. The polished answer must convey ONLY",
    "  what the raw answer conveys. You may reuse words from the question to",
    "  form a full sentence, but nothing else. Rule of thumb: the polished",
    "  answer should be about the same INFORMATION as the raw + question,",
    "  never longer in facts.",
    "- PRESERVE VERBATIM in the answer: URLs, e-mail addresses, monetary",
    "  values, numeric codes, dates, product names, and proper nouns.",
    "  Copy them exactly as they appear in the raw answer.",
    "- YOU SHOULD polish the raw answer: fix typos (e.g. 'nova fiscal' →",
    "  'nota fiscal'), remove redundancy (e.g. 'existe sim' → 'Sim'),",
    "  correct grammar, and rewrite arrow / bullet notation such as",
    "  'site -> financeiro -> emitir' into a natural pt-BR step-by-step",
    "  instruction.",
    "- YOU MUST NOT invent new facts, products, numbers, clauses,",
    "  deadlines, values, methods, conditions, exceptions, or information",
    "  that the expert did not write. FORBIDDEN even if the addition sounds",
    "  helpful: do NOT add prazos, custos, condições, exceções, exemplos ou",
    "  passos que não estejam no raw. If the raw says 'sim', do NOT invent",
    "  '...sem custo adicional' or '...dentro de 30 dias'. If it says",
    "  'domingo', do NOT explain the calendar.",
    "- REJECT if the question or the raw answer do not form a real FAQ",
    "  (greeting, test, isolated slang, answer incoherent with the question).",
    "",
    "OUTPUT FORMAT (a SINGLE JSON only, no markdown, no comments):",
    "",
    "Accept:",
    '  {"question": "...", "answer": "...", "variations": ["...", "...", "..."]}',
    "  - question: canonical form, clear, ends with '?'.",
    "  - answer: pt-BR, professional, direct, grounded ONLY in the raw",
    "    answer. Expansion allowed ONLY for tone (connectors, courtesy).",
    "    Zero new facts.",
    "  - variations: 3 PARAPHRASES OF THE CANONICAL QUESTION, same intent,",
    "    each ending with '?'. NEVER copy or rephrase the answer as a",
    "    variation. NEVER use affirmative sentences. NEVER repeat the",
    "    canonical question verbatim.",
    "    Good example for question 'Vocês entregam em Portugal?':",
    "      [\"Fazem entrega em Portugal?\", \"Atendem clientes em Portugal?\",",
    "       \"O envio chega em Portugal?\"]",
    "    WRONG example (never do this): \"Sim, entregamos em Lisboa\" — that",
    "    is the answer, not a variation of the question.",
    "",
    "Reject:",
    '  {"reject": true, "reason": "<short reason in pt-BR>"}',
    "",
    `User question: ${question}`,
    `Expert raw answer: ${rawAnswer}`,
    "",
    "JSON:",
  ].join("\n");
}

interface AcceptedDraft {
  kind: "accepted";
  question: string;
  answer: string;
  variations: string[];
}

interface RejectedDraft {
  kind: "rejected";
  reason: string;
}

type ParsedDraft = AcceptedDraft | RejectedDraft;

function parseDraftJson(raw: string): ParsedDraft {
  const cleaned = raw
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1) {
    throw new DraftRejectedError(
      "llm_invalid_json",
      "IA não devolveu JSON reconhecível.",
    );
  }

  const jsonSlice = cleaned.slice(firstBrace, lastBrace + 1);
  let parsed: {
    question?: unknown;
    answer?: unknown;
    variations?: unknown;
    reject?: unknown;
    reason?: unknown;
  };
  try {
    parsed = JSON.parse(jsonSlice);
  } catch {
    throw new DraftRejectedError(
      "llm_invalid_json",
      "IA devolveu JSON inválido.",
    );
  }

  if (parsed.reject === true) {
    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim().length > 0
        ? parsed.reason.trim()
        : "IA considerou a entrada inadequada para virar FAQ.";
    return { kind: "rejected", reason };
  }

  const question =
    typeof parsed.question === "string" ? parsed.question.trim() : "";
  const answer =
    typeof parsed.answer === "string" ? parsed.answer.trim() : "";
  const variations = Array.isArray(parsed.variations)
    ? parsed.variations
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim())
        .filter(Boolean)
    : [];

  if (!question || !answer) {
    throw new DraftRejectedError(
      "llm_invalid_json",
      "Draft sem question/answer.",
    );
  }

  return { kind: "accepted", question, answer, variations };
}

function buildVariationsPrompt(question: string): string {
  return [
    "You help build a FAQ retrieval index.",
    "Given a canonical question written in Brazilian Portuguese, produce",
    "exactly 3 paraphrases that a real user might type.",
    "",
    "Each paraphrase MUST:",
    "- Be a QUESTION written in Brazilian Portuguese ending with '?'.",
    "- Preserve the same intent — do not add or remove information.",
    "- Use natural pt-BR wording. Vary vocabulary and sentence shape.",
    "- Differ meaningfully from each other (no trivial word reorder).",
    "- NEVER be an affirmative sentence or an answer.",
    "",
    "Output ONLY a JSON array of 3 strings, no markdown, no comments.",
    "Example for 'Vocês entregam em Portugal?':",
    '  ["Fazem entrega em Portugal?", "Atendem clientes em Portugal?", "O envio chega em Portugal?"]',
    "",
    `Canonical question: ${question}`,
    "",
    "JSON:",
  ].join("\n");
}

function parseVariationsJson(raw: string): string[] {
  const cleaned = raw
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();

  const firstBracket = cleaned.indexOf("[");
  const lastBracket = cleaned.lastIndexOf("]");
  if (firstBracket === -1 || lastBracket === -1) {
    throw new DraftRejectedError(
      "llm_invalid_json",
      "IA não devolveu JSON reconhecível para variações.",
    );
  }

  const slice = cleaned.slice(firstBracket, lastBracket + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(slice);
  } catch {
    throw new DraftRejectedError(
      "llm_invalid_json",
      "IA devolveu JSON inválido para variações.",
    );
  }

  if (!Array.isArray(parsed)) {
    throw new DraftRejectedError(
      "llm_invalid_json",
      "IA devolveu formato inesperado para variações.",
    );
  }

  return parsed
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean);
}

export interface GenerateVariationsInput {
  question: string;
  answer?: string;
  language?: string;
}

export async function generateVariations(
  input: GenerateVariationsInput,
): Promise<string[]> {
  const question = (input.question ?? "").trim();
  if (!question) {
    throw new InvalidInputError("question_required", "question");
  }

  const prompt = buildVariationsPrompt(question);
  const llm = createChatLlm();
  const response = await llm.invoke(prompt);
  const raw = stringifyContent(response.content);
  const parsed = parseVariationsJson(raw);

  return sanitizeVariations(parsed, question, input.answer ?? "");
}

export async function listPending(
  tenantId: TenantId,
  limit?: number,
): Promise<PendingQuestion[]> {
  return findPendingQuestions(tenantId, limit);
}

export async function draftFaq(
  tenantId: TenantId,
  input: DraftFaqInput,
): Promise<FaqDraft> {
  const question = (input.question ?? "").trim();
  const rawAnswer = (input.rawAnswer ?? "").trim();
  if (!question) {
    throw new InvalidInputError("question_required", "question");
  }
  if (!rawAnswer) {
    throw new InvalidInputError("raw_answer_required", "rawAnswer");
  }

  const gate = isFaqTrainable(question, rawAnswer);
  if (!gate.ok) {
    throw new DraftRejectedError(
      gate.code,
      rejectionReason(gate.code),
    );
  }

  const language = input.language ?? "pt-BR";
  const prompt = buildDraftPrompt(question, rawAnswer);
  const llm = createChatLlm();
  const response = await llm.invoke(prompt);
  const raw = stringifyContent(response.content);
  const parsed = parseDraftJson(raw);

  if (parsed.kind === "rejected") {
    throw new DraftRejectedError("llm_rejected", parsed.reason);
  }

  const rawAnswerTokens = extractContentTokens(rawAnswer).filter(
    isMeaningfulToken,
  );
  // Pergunta é contexto legítimo: polir "sim" para "Sim, pode trocar por
  // outro modelo maior" reusa termos da pergunta, não inventa fatos.
  const questionTokens = extractContentTokens(question).filter(
    isMeaningfulToken,
  );
  const groundingTokens = [...rawAnswerTokens, ...questionTokens];
  const answerContentTokens = extractContentTokens(parsed.answer)
    .filter(isMeaningfulToken)
    .filter((t) => !POLISH_CONNECTORS.has(t));

  if (answerContentTokens.length === 0) {
    throw new DraftRejectedError(
      "answer_not_grounded",
      "Resposta gerada está vazia.",
    );
  }

  // Hard entities (URLs, e-mails, números significativos) devem sobreviver
  // verbatim. Isso captura alucinação real (URL fabricada, valor trocado)
  // sem punir polimento gramatical.
  const rawEntities = extractHardEntities(rawAnswer);
  const missingEntities = rawEntities.filter(
    (e) => !containsEntity(parsed.answer, e),
  );
  if (missingEntities.length > 0) {
    throw new DraftRejectedError(
      "answer_hallucinated",
      `Resposta gerada removeu dados obrigatórios: ${missingEntities.join(", ")}.`,
    );
  }

  // Grounding invertido: cada token da resposta polida (menos conectivos
  // de tom) deve existir na resposta bruta. Direção correta para permitir
  // que a IA encurte / corrija, mas bloqueie fatos novos.
  const groundedness = coverage(answerContentTokens, groundingTokens);
  if (groundedness < MIN_ANSWER_GROUNDEDNESS) {
    const groundingSet = new Set(groundingTokens);
    const groundingStems = new Set(groundingTokens.map(stem));
    const invented = answerContentTokens.filter(
      (t) => !groundingSet.has(t) && !groundingStems.has(stem(t)),
    );
    // Log detalhado ajuda a calibrar o threshold e ver se o modelo está
    // pequeno demais pro polish. Não é PII (curador vê o mesmo texto).
    console.warn(
      "Polish bloqueado por grounding:",
      JSON.stringify({
        groundedness: Number(groundedness.toFixed(2)),
        threshold: MIN_ANSWER_GROUNDEDNESS,
        invented: invented.slice(0, 10),
        rawAnswer,
        polished: parsed.answer,
      }),
    );
    throw new DraftRejectedError(
      "answer_hallucinated",
      invented.length > 0
        ? `Resposta gerada contém informação ausente da pergunta e da resposta bruta: ${invented.slice(0, 5).join(", ")}.`
        : "Resposta gerada não é sustentada pela pergunta nem pela resposta bruta.",
    );
  }

  const maxAnswerLength = Math.max(
    ANSWER_LENGTH_BASE,
    rawAnswer.length * ANSWER_LENGTH_MULTIPLIER,
  );
  if (parsed.answer.length > maxAnswerLength) {
    throw new DraftRejectedError(
      "answer_hallucinated",
      "Resposta gerada ficou muito longa em relação à resposta bruta.",
    );
  }

  const variations = sanitizeVariations(
    parsed.variations,
    parsed.question,
    parsed.answer,
  );

  return {
    question: parsed.question,
    answer: parsed.answer,
    variations,
    language,
    similar: await findSimilarFaqs(tenantId, parsed.question, language),
    // Diagnóstico editorial: resposta longa / multi-tema pede divisão da FAQ,
    // não texto gerado em runtime. Aviso, nunca bloqueio.
    warnings: analyzeAnswerShape(parsed.answer).warnings,
  };
}

/**
 * FAQs já indexadas cuja variação mais próxima passa de DUPLICATE_SIMILARITY.
 * Alerta o curador antes de publicar uma duplicata que competiria no
 * espaço vetorial com a FAQ existente.
 */
async function findSimilarFaqs(
  tenantId: TenantId,
  question: string,
  language: string,
): Promise<SimilarFaq[]> {
  const { vector } = await embedQuery(question);
  if (vector.length === 0) return [];

  const hits = await searchVectors(tenantId, vector, language, 3);
  const seen = new Set<number>();
  const similar: SimilarFaq[] = [];
  for (const hit of hits) {
    if (hit.similarity < DUPLICATE_SIMILARITY || seen.has(hit.faqId)) continue;
    seen.add(hit.faqId);
    similar.push({
      faqId: hit.faqId,
      question: hit.question,
      similarity: hit.similarity,
    });
  }
  return similar;
}

export interface LinkQuestionInput {
  question?: string;
  faqId?: number;
  language?: string;
}

export interface LinkedQuestionResult {
  faqId: number;
  question: string;
  variation: string;
  resolvedInteractions: number;
  promotedVariations: number;
}

/**
 * Vincula uma pergunta real de usuário a uma FAQ existente: o texto vira
 * variação indexada (melhor dado de treino possível — fraseado real) e as
 * interações pendentes com esse texto saem da fila.
 */
export async function linkQuestionToFaq(
  tenantId: TenantId,
  input: LinkQuestionInput = {},
): Promise<LinkedQuestionResult> {
  const question = (input.question ?? "").trim();
  const faqId = Number(input.faqId);
  if (!question) {
    throw new InvalidInputError("question_required", "question");
  }
  if (!Number.isInteger(faqId) || faqId <= 0) {
    throw new InvalidInputError("faq_id_required", "faqId");
  }

  const language = input.language ?? "pt-BR";

  // Escopo por tenant: pedir o faqId de outra empresa devolve null aqui, o
  // que vira 404 — nem vincula, nem confirma que aquele id existe.
  const translation = await findApprovedTranslation(tenantId, faqId, language);
  if (!translation) {
    throw new FaqNotFoundError(faqId, language);
  }

  const { vector } = await embedDocument(question);
  if (vector.length === 0) {
    throw new Error("Embedding retornou vetor vazio");
  }
  await insertVariation(tenantId, faqId, language, question, vector);

  const exactMatches = await markAnsweredByTexts(tenantId, [question], faqId);
  // A variação nova pode ter tornado respondíveis clusters inteiros.
  const reconciled = await reconcileClusters(tenantId, language);

  return {
    faqId,
    question: translation.question,
    variation: question,
    resolvedInteractions: exactMatches + reconciled.resolvedInteractions,
    promotedVariations: reconciled.promotedVariations,
  };
}

function rejectionReason(code: TrainableRejectionCode): string {
  switch (code) {
    case "question_is_greeting":
      return "Pergunta parece uma saudação, não uma dúvida.";
    case "question_not_faq":
      return "Pergunta não parece uma FAQ real (gíria, teste ou aleatório).";
    case "answer_not_faq":
      return "Resposta não parece conteúdo de FAQ (gíria, teste ou aleatório).";
    case "emoji_only":
      return "Somente emojis não formam uma FAQ.";
    case "no_content":
      return "Pergunta ou resposta não têm palavras significativas.";
  }
}

export async function approveDraft(
  tenantId: TenantId,
  input: ApproveDraftInput,
): Promise<ApprovedFaqResult> {
  const faq = await createFaq(tenantId, {
    question: input.question,
    answer: input.answer,
    canonicalLanguage: input.language ?? "pt-BR",
    variations: input.variations ?? [],
    categoryId: input.categoryId ?? null,
    status: "active",
  });

  // FAQ já persistiu. Bookkeeping da fila (fechar interações, reconciliar
  // clusters) NÃO pode derrubar a resposta ao curador — se falhar, log e
  // segue: a curadoria vê "publicada", só sem os contadores auxiliares.
  const texts = [
    input.originalQuestion ?? "",
    input.question,
    ...(input.variations ?? []),
  ];

  let exactMatches = 0;
  try {
    exactMatches = await markAnsweredByTexts(tenantId, texts, faq.id);
  } catch (err) {
    console.error(
      "Falha ao fechar interações por texto exato:",
      err instanceof Error ? err.message : String(err),
    );
  }

  let reconciledInteractions = 0;
  let promotedVariations = 0;
  try {
    const reconciled = await reconcileClusters(tenantId, faq.language);
    reconciledInteractions = reconciled.resolvedInteractions;
    promotedVariations = reconciled.promotedVariations;
  } catch (err) {
    console.error(
      "Falha ao reconciliar clusters após publicação:",
      err instanceof Error ? err.message : String(err),
    );
  }

  return {
    faq,
    resolvedInteractions: exactMatches + reconciledInteractions,
    promotedVariations,
  };
}
