import { randomUUID } from "node:crypto";

import { logInteraction } from "../interactions/interactions.repository.js";
import { resolvePersonaTexts } from "../settings/settings.service.js";
import { assignCluster } from "../unanswered/unanswered.service.js";

import { classifyMessage, shouldBlockMessage } from "./guardrails.js";
import { embedQuery } from "./retrieval/embeddings.js";
import { ANSWER_THRESHOLD } from "./retrieval/thresholds.js";
import {
  searchVectors,
  type VectorSearchHit,
} from "./retrieval/vector-store.js";

import type { InteractionInput } from "../interactions/interactions.repository.js";
import type { TenantId } from "../tenants/tenant.types.js";

// Fluxo retrieval-only: acima de ANSWER responde verbatim; abaixo cai no
// fallback + fila de curadoria. Nenhum LLM no hot path — respostas são
// sempre as aprovadas.
//
// Os textos que o bot escreve por conta própria (saudação, identidade, "não
// encontrei", "não entendi") vêm da persona configurada em /admin/settings —
// ver `modules/settings`. Pergunta sobre o próprio bot ("qual seu nome?") é
// respondida a partir de `bot_settings`, sem retrieval.
//
// Na resposta de FAQ a persona NÃO entra: o texto aprovado é devolvido byte a
// byte, sem prefixo e sem reescrita. Uma abertura fixa ("Claro! ") colada em
// toda resposta soa robótica exatamente por ser sempre a mesma — o tom da
// resposta mora no texto curado. Ver `.claude/rules/faq-authoring.md`.
export { ANSWER_THRESHOLD };
const TOP_K = 5;
const MAX_SOURCES = 3;

export interface ChatRequestBody {
  message?: string;
  sessionId?: string;
  language?: string;
  /**
   * `admin` = teste do curador em /admin/chat. Não registra `interactions`,
   * não clusteriza, não polui métricas com o que o admin está simulando.
   */
  mode?: "user" | "admin";
  /**
   * Slug público do tenant, enviado por `/chat/:slug`. É consumido pelo
   * CONTROLLER, que o traduz em `tenantId` — este serviço nunca o lê. Fica
   * declarado aqui só para o corpo da requisição ter um tipo só.
   */
  tenantSlug?: string;
}

export interface ChatSource {
  faqId: number;
  question: string;
  similarity: number;
}

export interface ChatReply {
  status: "ok" | "blocked" | "error";
  reply: string;
  provider: string;
  sessionId: string;
  matched: boolean;
  sources?: ChatSource[];
  /**
   * Código estável para o frontend escolher a UX (`chat.error.<code>`). O
   * `reply` que acompanha um erro é genérico de propósito: detalhe de driver
   * (host, porta, nome de coluna) não vai para a bolha de chat de um visitante
   * anônimo. Ver `.claude/rules/error-handling.md`.
   */
  code?: string;
}

/** Texto neutro exibido se o frontend não traduzir `code`. */
const GENERIC_ERROR_REPLY =
  "Não consegui buscar a resposta agora. Tente novamente em instantes.";

/** Dedupe por faqId — várias variações do mesmo FAQ podem entrar no top-K. */
function dedupeByFaq(hits: VectorSearchHit[], limit: number): ChatSource[] {
  const out: ChatSource[] = [];
  const seen = new Set<number>();
  for (const hit of hits) {
    if (seen.has(hit.faqId)) continue;
    seen.add(hit.faqId);
    out.push({
      faqId: hit.faqId,
      question: hit.question,
      similarity: hit.similarity,
    });
    if (out.length >= limit) break;
  }
  return out;
}

export async function generateChatReply(
  tenantId: TenantId,
  body: ChatRequestBody = {},
): Promise<ChatReply> {
  const message = body.message ?? "";
  const sessionId = body.sessionId?.trim() || randomUUID();
  const language = body.language ?? "pt-BR";
  const isAdmin = body.mode === "admin";

  // Análise / clusterização são inertes no modo admin. Encapsula pra não
  // esquecer de checar `isAdmin` em cada call site.
  //
  // A escrita analítica é bookkeeping puro: a resposta ao usuário já está
  // decidida quando ela roda. Uma falha aqui (sessionId longo demais para
  // VARCHAR(100), Postgres em recovery) é registrada e engolida — jamais
  // descarta uma resposta já recuperada nem vira 500 numa saudação.
  const trackInteraction = async (input: InteractionInput): Promise<void> => {
    if (isAdmin) return;
    try {
      await logInteraction(tenantId, input);
    } catch (err) {
      console.error(
        "Falha ao registrar interação:",
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  if (shouldBlockMessage(message)) {
    return {
      status: "blocked",
      reply: "Mensagem inválida ou vazia.",
      code: "invalid_message",
      provider: "retrieval",
      sessionId,
      matched: false,
    };
  }

  const quality = classifyMessage(message);

  if (quality.kind === "greeting") {
    const persona = await resolvePersonaTexts(tenantId);

    await trackInteraction({
      sessionId,
      userQuery: message,
      matchedFaqId: null,
      similarityScore: null,
      wasAnswered: true,
      interactionType: "GREETING",
      userLanguage: language,
    });

    return {
      status: "ok",
      reply: persona.greeting,
      provider: "intent-gate",
      sessionId,
      matched: false,
    };
  }

  // Pergunta sobre o próprio bot: a identidade mora em `bot_settings`, então
  // responder daqui mantém nome/gênero sempre em dia — uma FAQ com o nome
  // dentro ficaria stale no primeiro rename em /admin/settings.
  if (quality.kind === "identity") {
    const persona = await resolvePersonaTexts(tenantId);

    await trackInteraction({
      sessionId,
      userQuery: message,
      matchedFaqId: null,
      similarityScore: null,
      wasAnswered: true,
      interactionType: "IDENTITY",
      userLanguage: language,
    });

    return {
      status: "ok",
      reply: persona.identity,
      provider: "intent-gate",
      sessionId,
      matched: false,
    };
  }

  if (quality.kind === "junk") {
    const persona = await resolvePersonaTexts(tenantId);

    await trackInteraction({
      sessionId,
      userQuery: message,
      matchedFaqId: null,
      similarityScore: null,
      wasAnswered: true,
      interactionType: "OUT_OF_SCOPE",
      userLanguage: language,
    });

    return {
      status: "ok",
      reply: persona.junk,
      provider: "intent-gate",
      sessionId,
      matched: false,
    };
  }

  try {
    const { vector } = await embedQuery(message);
    if (vector.length === 0) {
      throw new Error("Embedding retornou vetor vazio");
    }

    const hits = await searchVectors(tenantId, vector, language, TOP_K);
    const bestHit = hits[0];

    if (bestHit !== undefined && bestHit.similarity >= ANSWER_THRESHOLD) {
      await trackInteraction({
        sessionId,
        userQuery: message,
        matchedFaqId: bestHit.faqId,
        similarityScore: bestHit.similarity,
        wasAnswered: true,
        interactionType: "FAQ_ANSWERED",
        userLanguage: language,
      });

      // A persona não toca na resposta aprovada — nem reescrita, nem prefixo.
      // `bestHit.answer` é devolvido byte a byte como foi curado.
      return {
        status: "ok",
        reply: bestHit.answer,
        provider: "retrieval",
        sessionId,
        matched: true,
        sources: dedupeByFaq(hits, MAX_SOURCES),
      };
    }

    // Clusteriza antes de logar: o vetor já está em mãos, então agrupar por
    // significado não custa chamada extra ao Ollama. Falha aqui é problema de
    // bookkeeping da fila — registrada, mas nunca degrada a resposta ao
    // usuário, que já está decidida neste ponto.
    let clusterId: number | null = null;
    if (!isAdmin) {
      try {
        clusterId = await assignCluster(tenantId, { vector, language, text: message });
      } catch (err) {
        console.error(
          "Falha ao clusterizar pergunta sem resposta:",
          err instanceof Error ? err.message : String(err),
        );
      }
    }

    await trackInteraction({
      sessionId,
      userQuery: message,
      matchedFaqId: null,
      similarityScore: bestHit?.similarity ?? null,
      wasAnswered: false,
      interactionType: "UNANSWERED_BUSINESS",
      userLanguage: language,
      clusterId,
    });

    // Fallback do admin não menciona "já registrei sua pergunta" — no modo
    // admin nada é registrado; a mensagem só reflete que a base ainda não tem
    // essa resposta. O frontend anexa um botão "responder agora" a esta
    // mensagem para transformar a própria pergunta em FAQ.
    let reply: string;
    if (isAdmin) {
      reply = "Ainda não tenho essa resposta na base.";
    } else {
      const persona = await resolvePersonaTexts(tenantId);
      reply = persona.fallback;
    }

    return {
      status: "ok",
      reply,
      provider: "retrieval",
      sessionId,
      matched: false,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error("Chat retrieval error:", detail);
    return {
      status: "error",
      reply: GENERIC_ERROR_REPLY,
      code: "retrieval_unavailable",
      provider: "retrieval",
      sessionId,
      matched: false,
    };
  }
}
