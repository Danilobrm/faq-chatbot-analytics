import { createEmbeddingsClient } from "../ollama-client.js";

export interface EmbeddingResult {
  input: string;
  vector: number[];
}

// nomic-embed-text é treinado com prefixos de tarefa: queries e documentos
// ocupam subespaços distintos do embedding. Sem o prefixo correto a
// similaridade query↔documento degrada de forma significativa.
const QUERY_PREFIX = "search_query: ";
const DOCUMENT_PREFIX = "search_document: ";

async function embed(prefix: string, input: string): Promise<EmbeddingResult> {
  const client = createEmbeddingsClient();
  const vector = await client.embedQuery(`${prefix}${input}`);
  return { input, vector };
}

/** Embedding para a mensagem do usuário (lado da busca). */
export async function embedQuery(input: string): Promise<EmbeddingResult> {
  return embed(QUERY_PREFIX, input);
}

/** Embedding para textos indexados (variações de FAQ). */
export async function embedDocument(input: string): Promise<EmbeddingResult> {
  return embed(DOCUMENT_PREFIX, input);
}
