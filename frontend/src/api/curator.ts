import { request } from './client.ts';

export interface PendingQuestion {
  question: string;
  askedCount: number;
  lastAskedAt: string;
  lastSimilarity: number | null;
  /** Cluster semântico. `null` = linha legada, agrupada só por texto. */
  clusterId?: number | null;
  /** Outros fraseados da mesma pergunta agrupados no cluster. */
  variants?: string[];
}

export interface SimilarFaq {
  faqId: number;
  question: string;
  similarity: number;
}

export type AnswerShapeCode =
  'answer_too_long' | 'answer_multi_topic' | 'answer_unstructured_steps';

export interface FaqDraft {
  question: string;
  answer: string;
  variations: string[];
  language: string;
  similar?: SimilarFaq[];
  /** Avisos editoriais da curadoria. Nunca bloqueiam a publicação. */
  warnings?: AnswerShapeCode[];
}

export interface LinkedFaq {
  faqId: number;
  question: string;
  variation: string;
  resolvedInteractions: number;
  promotedVariations?: number;
}

export interface ApprovedFaq {
  id: number;
  question: string;
  answer: string;
  language: string;
  resolvedInteractions: number;
  /** Perguntas reais que viraram variações indexadas na reconciliação. */
  promotedVariations?: number;
}

/** Constrói o mapper de 422 preservando os fallbacks pt-BR já existentes. */
function toDraftRejected(fallbackReason: string) {
  return (payload: unknown): Error => {
    const data = payload as { code?: string; reason?: string } | null;
    return new DraftRejectedError(
      data?.code ?? 'unknown',
      data?.reason ?? fallbackReason,
    );
  };
}

export class DraftRejectedError extends Error {
  readonly code: string;
  readonly reason: string;

  constructor(code: string, reason: string) {
    super(reason);
    this.name = 'DraftRejectedError';
    this.code = code;
    this.reason = reason;
  }
}

export async function fetchPending(limit = 10): Promise<PendingQuestion[]> {
  const data = await request<{ items: PendingQuestion[] }>(
    `/api/curator/pending?limit=${limit}`,
  );
  return data.items;
}

export function draftFaq(
  question: string,
  rawAnswer: string,
): Promise<FaqDraft> {
  return request<FaqDraft>('/api/curator/draft', {
    method: 'POST',
    body: { question, rawAnswer },
    onStatus: { 422: toDraftRejected('Entrada rejeitada pelo curador.') },
  });
}

export function approveDraft(
  draft: FaqDraft,
  originalQuestion?: string,
): Promise<ApprovedFaq> {
  return request<ApprovedFaq>('/api/curator/approve', {
    method: 'POST',
    body: { ...draft, originalQuestion },
  });
}

export function linkToFaq(
  question: string,
  faqId: number,
): Promise<LinkedFaq> {
  return request<LinkedFaq>('/api/curator/link', {
    method: 'POST',
    body: { question, faqId },
  });
}

export async function generateVariations(
  question: string,
  answer?: string,
): Promise<string[]> {
  const data = await request<{ variations: string[] }>(
    '/api/curator/variations',
    {
      method: 'POST',
      body: { question, answer },
      onStatus: { 422: toDraftRejected('Falha ao gerar variações.') },
    },
  );
  return data.variations;
}
