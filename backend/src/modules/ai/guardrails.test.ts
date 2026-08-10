import { describe, expect, it } from "vitest";

import {
  analyzeAnswerShape,
  classifyIntent,
  classifyMessage,
  isFaqTrainable,
  shouldBlockMessage,
} from "./guardrails.js";

describe("shouldBlockMessage", () => {
  it("blocks non-string input", () => {
    expect(shouldBlockMessage(undefined)).toBe(true);
    expect(shouldBlockMessage(null)).toBe(true);
    expect(shouldBlockMessage(42)).toBe(true);
  });

  it("blocks empty / whitespace strings", () => {
    expect(shouldBlockMessage("")).toBe(true);
    expect(shouldBlockMessage("   ")).toBe(true);
  });

  it("accepts meaningful strings", () => {
    expect(shouldBlockMessage("oi")).toBe(false);
    expect(shouldBlockMessage("como troco minha senha?")).toBe(false);
  });
});

describe("classifyIntent", () => {
  it("routes bare greetings to canned reply", () => {
    for (const g of ["oi", "olá", "hi", "hello", "bom dia"]) {
      const result = classifyIntent(g);
      expect(result.intent).toBe("greeting");
      expect(result.cannedReply).toBeTruthy();
    }
  });

  it("routes real questions to faq_query", () => {
    const result = classifyIntent("como faço para trocar minha senha?");
    expect(result.intent).toBe("faq_query");
    expect(result.cannedReply).toBeUndefined();
  });

  it("does not misclassify a question that contains a greeting word", () => {
    const result = classifyIntent("oi, qual o horário de atendimento?");
    expect(result.intent).toBe("faq_query");
  });

  // Regressão: `normalize` só tirava pontuação FINAL, então "bem?" sobrevivia
  // como token residual e a saudação virava pergunta de negócio — abrindo
  // cluster na fila do curador que reconciliação nenhuma fecha.
  it("still detects the greeting when punctuation sits inside the message", () => {
    for (const g of [
      "Oi, tudo bem?",
      "Olá, bom dia!",
      "Bom dia, tudo bem?",
      "obrigado, valeu!",
      "E aí, beleza?",
    ]) {
      expect(classifyIntent(g).intent).toBe("greeting");
    }
  });
});

describe("isFaqTrainable", () => {
  it("accepts a real question+answer pair", () => {
    const result = isFaqTrainable(
      "Como troco minha senha?",
      "Acesse Configurações > Segurança e clique em Alterar senha.",
    );
    expect(result.ok).toBe(true);
  });

  it("rejects greeting-only question", () => {
    const result = isFaqTrainable("oi", "resposta qualquer válida aqui");
    expect(result).toEqual({ ok: false, code: "question_is_greeting" });
  });

  it("rejects emoji-only content", () => {
    const result = isFaqTrainable("👍👍", "resposta válida");
    expect(result).toEqual({ ok: false, code: "emoji_only" });
  });

  it("rejects junk answers", () => {
    const result = isFaqTrainable("Como reseto minha senha?", "kkkk");
    expect(result).toEqual({ ok: false, code: "answer_not_faq" });
  });
});

describe("classifyMessage", () => {
  it("labels greeting", () => {
    expect(classifyMessage("oi").kind).toBe("greeting");
  });

  it("labels a comma-separated greeting as greeting, not a business question", () => {
    expect(classifyMessage("Oi, tudo bem?").kind).toBe("greeting");
  });

  it("labels meaningful question", () => {
    expect(classifyMessage("como reset senha").kind).toBe("meaningful");
  });

  it("labels emoji-only as junk", () => {
    const r = classifyMessage("🙂");
    expect(r.kind).toBe("junk");
    expect(r.reason).toBe("emoji_only");
  });

  it("labels blocklisted junk", () => {
    const r = classifyMessage("kkkk");
    expect(r.kind).toBe("junk");
  });
});

describe("classifyMessage — identidade do bot", () => {
  it.each([
    "Qual é o seu nome?",
    "qual seu nome",
    "qual o teu nome?",
    "Como você se chama?",
    "como vc se chama",
    "Quem é você?",
    "quem eh vc",
    "Qual o nome do assistente?",
    "Você é um robô?",
    "voce e uma ia",
  ])("classifies %j as identity", (message) => {
    const r = classifyMessage(message);
    expect(r.kind).toBe("identity");
    expect(r.reason).toBe("identity");
  });

  it("still classifies identity after a greeting prefix", () => {
    expect(classifyMessage("oi, qual seu nome?").kind).toBe("identity");
  });

  it.each([
    "Qual o nome do sistema?",
    "Qual é o seu horário de atendimento?",
    "Como faço para trocar meu nome no cadastro?",
    "Quem é o responsável pelo financeiro?",
    "Vocês entregam em Portugal?",
  ])("does not swallow the business question %j", (message) => {
    expect(classifyMessage(message).kind).toBe("meaningful");
  });
});

describe("analyzeAnswerShape", () => {
  it("accepts a short single-topic answer", () => {
    const r = analyzeAnswerShape(
      "Aceitamos cartão de crédito, débito, Pix e boleto.",
    );
    expect(r.ok).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it("treats empty answer as shapeless, not broken", () => {
    expect(analyzeAnswerShape("   ")).toEqual({ ok: true, warnings: [] });
  });

  it("flags an answer past the char budget", () => {
    const long = `${"Detalhe da política de devolução. ".repeat(25)}`;
    expect(analyzeAnswerShape(long).warnings).toContain("answer_too_long");
  });

  it("flags an answer with more than five sentences", () => {
    const many = "Um. Dois. Três. Quatro. Cinco. Seis.";
    expect(analyzeAnswerShape(many).warnings).toContain("answer_too_long");
  });

  it("flags multi-topic when the answer embeds several questions", () => {
    const answer =
      "Quer rastrear? Acesse Meus pedidos. Quer cancelar? Fale com o suporte.";
    expect(analyzeAnswerShape(answer).warnings).toContain("answer_multi_topic");
  });

  it("flags multi-topic on repeated topic shifts in a long answer", () => {
    const answer =
      "O prazo de entrega padrão é de cinco dias úteis para todas as capitais do país, contados a partir da confirmação do pagamento. " +
      "Já para o interior o prazo sobe para dez dias úteis, dependendo da transportadora responsável pela região. " +
      "Por outro lado, pedidos internacionais seguem uma tabela própria de prazos informada no checkout.";
    expect(analyzeAnswerShape(answer).warnings).toContain("answer_multi_topic");
  });

  it("does not flag a single topic shift in a short answer", () => {
    const answer = "Aceitamos Pix. Se preferir, também aceitamos boleto.";
    expect(analyzeAnswerShape(answer).warnings).not.toContain(
      "answer_multi_topic",
    );
  });

  it("flags three or more sequence markers in running text", () => {
    const answer =
      "Primeiro acesse sua conta, depois abra o menu financeiro, em seguida escolha a fatura e por fim clique em gerar.";
    expect(analyzeAnswerShape(answer).warnings).toContain(
      "answer_unstructured_steps",
    );
  });

  it("does not flag sequence markers when the answer is already a list", () => {
    const answer =
      "Siga os passos:\n- Primeiro acesse sua conta\n- Depois abra o financeiro\n- Em seguida escolha a fatura\n- Por fim clique em gerar";
    expect(analyzeAnswerShape(answer).warnings).not.toContain(
      "answer_unstructured_steps",
    );
  });
});
