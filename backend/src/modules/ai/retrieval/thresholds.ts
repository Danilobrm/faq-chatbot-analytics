/**
 * Limiares de similaridade compartilhados.
 *
 * Moram fora de `llm.ts` porque a fila de curadoria precisa do MESMO
 * `ANSWER_THRESHOLD` que o chat usa: um item da fila só é fechado se o bot
 * hoje responderia. Duas noções de "respondida" divergem em silêncio e
 * quebram a confiança na fila e nas métricas.
 */

/** Acima disso o retrieval responde verbatim. */
export const ANSWER_THRESHOLD = 0.75;

/**
 * Acima disso duas perguntas sem resposta são a MESMA pergunta e caem no
 * mesmo cluster. Mais alto que ANSWER_THRESHOLD de propósito: agrupar errado
 * faz o curador responder uma coisa para quem perguntou outra.
 */
export const CLUSTER_THRESHOLD = 0.85;
