import { embedDocument } from "../ai/retrieval/embeddings.js";
import {
  ANSWER_THRESHOLD,
  CLUSTER_THRESHOLD,
} from "../ai/retrieval/thresholds.js";
import {
  insertVariationIfAbsent,
  searchVectors,
} from "../ai/retrieval/vector-store.js";

import {
  createCluster,
  findClusterQuestions,
  findNearestOpenCluster,
  findOpenClusters,
  resolveCluster,
  touchCluster,
} from "./unanswered.repository.js";

import type { TenantId } from "../tenants/tenant.types.js";

/**
 * Teto de perguntas reais promovidas a variação por cluster resolvido.
 * Sem teto, um cluster popular despeja dezenas de vetores quase idênticos
 * no índice e passa a dominar a busca de FAQs vizinhas.
 */
export const MAX_PROMOTED_VARIATIONS = 5;

export interface AssignClusterInput {
  vector: number[];
  language: string;
  text: string;
}

/**
 * Encaixa a pergunta sem resposta em um cluster semântico — cria um novo se
 * ela não pertencer a nenhum aberto.
 *
 * O vetor vem pronto de quem chamou: no fluxo de chat ele já foi calculado
 * para a busca de FAQs, então clusterizar não custa nenhuma chamada extra
 * ao Ollama.
 */
export async function assignCluster(
  tenantId: TenantId,
  input: AssignClusterInput,
): Promise<number | null> {
  const text = input.text.trim();
  if (input.vector.length === 0 || text.length === 0) return null;

  const match = await findNearestOpenCluster(
    tenantId,
    input.vector,
    input.language,
    CLUSTER_THRESHOLD,
  );

  if (match) {
    await touchCluster(tenantId, match.id);
    return match.id;
  }

  return createCluster(tenantId, input.language, text, input.vector);
}

export interface ResolvedCluster {
  clusterId: number;
  faqId: number;
  similarity: number;
  resolvedInteractions: number;
  promotedVariations: number;
}

export interface ReconcileResult {
  clustersChecked: number;
  resolved: ResolvedCluster[];
  resolvedInteractions: number;
  promotedVariations: number;
}

/**
 * Varre a fila e fecha todo cluster que a base já responde.
 *
 * O teste é a MESMA `searchVectors` + o MESMO `ANSWER_THRESHOLD` do chat: o
 * item sai da fila se e somente se o bot hoje responderia. Um segundo critério
 * de "respondida" divergiria do chat em silêncio.
 *
 * Ao fechar, as perguntas reais do cluster viram variações indexadas do FAQ
 * que as resolveu — é assim que o retrieval melhora com uso, sem LLM.
 *
 * O FAQ que resolve o cluster é necessariamente do mesmo tenant: a busca é
 * feita com `searchVectors(tenantId, ...)`, então o isolamento sai por
 * construção, não por checagem extra.
 */
export async function reconcileClusters(
  tenantId: TenantId,
  language?: string,
): Promise<ReconcileResult> {
  const clusters = await findOpenClusters(tenantId, language);
  const resolved: ResolvedCluster[] = [];

  for (const cluster of clusters) {
    if (cluster.embedding.length === 0) continue;

    const hits = await searchVectors(
      tenantId,
      cluster.embedding,
      cluster.language,
      1,
    );
    const best = hits[0];
    if (!best || best.similarity < ANSWER_THRESHOLD) continue;

    const promotedVariations = await promoteClusterQuestions(
      tenantId,
      cluster.id,
      best.faqId,
      cluster.language,
    );
    const resolvedInteractions = await resolveCluster(
      tenantId,
      cluster.id,
      best.faqId,
    );

    resolved.push({
      clusterId: cluster.id,
      faqId: best.faqId,
      similarity: best.similarity,
      resolvedInteractions,
      promotedVariations,
    });
  }

  return {
    clustersChecked: clusters.length,
    resolved,
    resolvedInteractions: resolved.reduce(
      (sum, r) => sum + r.resolvedInteractions,
      0,
    ),
    promotedVariations: resolved.reduce(
      (sum, r) => sum + r.promotedVariations,
      0,
    ),
  };
}

/**
 * Indexa como variação do FAQ os fraseados reais que caíram no cluster.
 * O portão é o próprio cluster (montado com CLUSTER_THRESHOLD, mais estrito
 * que o de resposta), então todo membro já é a mesma pergunta.
 */
async function promoteClusterQuestions(
  tenantId: TenantId,
  clusterId: number,
  faqId: number,
  language: string,
): Promise<number> {
  const questions = await findClusterQuestions(
    tenantId,
    clusterId,
    MAX_PROMOTED_VARIATIONS,
  );

  let promoted = 0;
  for (const question of questions) {
    const text = question.trim();
    if (!text) continue;

    const { vector } = await embedDocument(text);
    if (vector.length === 0) continue;

    if (await insertVariationIfAbsent(tenantId, faqId, language, text, vector)) {
      promoted += 1;
    }
  }

  return promoted;
}
