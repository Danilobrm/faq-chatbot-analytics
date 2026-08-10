import { embedDocument } from "../ai/retrieval/embeddings.js";
import {
  deleteVariationsForFaq,
  insertVariation,
} from "../ai/retrieval/vector-store.js";

import { InvalidInputError } from "../errors/invalidInput.error.js";

import {
  deleteFaq,
  findFaqs,
  saveFaq,
  type Faq,
  type FaqStatus,
} from "./faq.repository.js";

import type { TenantId } from "../tenants/tenant.types.js";

export class FaqNotFoundError extends Error {
  readonly faqId: number;
  readonly language: string;

  constructor(faqId: number, language: string) {
    super(`faq_not_found:${faqId}:${language}`);
    this.name = "FaqNotFoundError";
    this.faqId = faqId;
    this.language = language;
  }
}

export interface CreateFaqPayload {
  question?: string;
  answer?: string;
  categoryId?: number | null;
  status?: FaqStatus;
  canonicalLanguage?: string;
  variations?: string[];
}

export async function listFaqs(
  tenantId: TenantId,
  language?: string,
): Promise<Faq[]> {
  return findFaqs(tenantId, language);
}

export async function createFaq(
  tenantId: TenantId,
  payload: CreateFaqPayload,
): Promise<Faq> {
  const question = (payload.question ?? "").trim();
  const answer = (payload.answer ?? "").trim();
  if (!question) {
    throw new InvalidInputError("question_required", "question");
  }
  if (!answer) {
    throw new InvalidInputError("answer_required", "answer");
  }

  const canonicalLanguage = payload.canonicalLanguage ?? "pt-BR";

  // Embeddings ANTES da escrita: `saveFaq` publica a FAQ (status 'active' +
  // tradução 'approved'), e uma falha de Ollama depois disso deixaria uma FAQ
  // publicada com zero linhas em `faq_variations` — invisível para
  // `searchVectors`, mas visível no menu de sugestões. Falhar aqui não escreve
  // nada e o curador pode simplesmente repetir, sem gerar duplicata.
  const entries = await embedIndexEntries(question, payload.variations ?? []);

  const faq = await saveFaq(tenantId, {
    question,
    answer,
    categoryId: payload.categoryId ?? null,
    status: payload.status,
    canonicalLanguage,
  });

  try {
    await writeIndexEntries(tenantId, faq.id, canonicalLanguage, entries);
  } catch (err) {
    // Compensação: sem variações a FAQ é inalcançável pelo chat. Melhor não
    // existir do que existir publicada e sem resposta.
    await deleteFaq(tenantId, faq.id);
    throw err;
  }

  return faq;
}

interface IndexEntry {
  text: string;
  vector: number[];
}

/** Só embeddings — nenhuma escrita. Isola a chamada ao Ollama do commit. */
async function embedIndexEntries(
  question: string,
  variations: string[],
): Promise<IndexEntry[]> {
  const texts = [question, ...variations.map((v) => v.trim()).filter(Boolean)];
  const entries: IndexEntry[] = [];
  for (const text of texts) {
    const { vector } = await embedDocument(text);
    if (vector.length === 0) continue;
    entries.push({ text, vector });
  }
  return entries;
}

async function writeIndexEntries(
  tenantId: TenantId,
  faqId: number,
  language: string,
  entries: IndexEntry[],
): Promise<void> {
  for (const entry of entries) {
    await insertVariation(tenantId, faqId, language, entry.text, entry.vector);
  }
}

/**
 * Gera embeddings para a pergunta canônica + variações no idioma dado
 * e grava em faq_variations. Substitui variações existentes daquele idioma.
 *
 * A ordem é embed → delete → insert: se o Ollama falhar, as variações antigas
 * continuam de pé e a FAQ segue respondível.
 */
export async function indexFaq(
  tenantId: TenantId,
  faqId: number,
  language: string,
  question: string,
  variations: string[] = [],
): Promise<void> {
  const entries = await embedIndexEntries(question, variations);
  await deleteVariationsForFaq(tenantId, faqId, language);
  await writeIndexEntries(tenantId, faqId, language, entries);
}
