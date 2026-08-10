-- Seed de demonstração: DOIS tenants independentes, cada um com sua persona,
-- suas categorias, suas FAQs e seu próprio volume de interações.
--
-- Não usa TRUNCATE. Um TRUNCATE global apagaria os dados de qualquer outro
-- tenant do banco (inclusive o 'legado' adotado pela migração). Como toda FK
-- `tenant_id` é ON DELETE CASCADE, apagar as duas linhas de `tenants` derruba
-- exatamente — e somente — o que este arquivo criou.
--
-- Os usuários administradores NÃO nascem aqui: o hash bcrypt é gerado em
-- `src/scripts/seed.ts`, com a mesma função que o login usa para conferir.

BEGIN;

DELETE FROM tenants WHERE slug IN ('acme-shop', 'clinica-vida');

INSERT INTO tenants (slug, name) VALUES
    ('acme-shop',    'Acme Shop'),
    ('clinica-vida', 'Clínica Vida');

-- Persona de cada bot. Dois tons deliberadamente distintos, para que a
-- diferença entre os tenants apareça já na primeira saudação.
INSERT INTO bot_settings (tenant_id, name, personality, gender, languages)
SELECT id, 'Nina', 'friendly', 'female', ARRAY['pt-BR']
  FROM tenants WHERE slug = 'acme-shop';

INSERT INTO bot_settings (tenant_id, name, personality, gender, languages)
SELECT id, 'Théo', 'technical', 'male', ARRAY['pt-BR']
  FROM tenants WHERE slug = 'clinica-vida';

-- ===========================================================================
-- Tenant 1 — Acme Shop (e-commerce)
-- ===========================================================================
DO $$
DECLARE
    v_tenant INT;
    v_faq    INT;
    r        RECORD;
BEGIN
    SELECT id INTO v_tenant FROM tenants WHERE slug = 'acme-shop';

    INSERT INTO categories (tenant_id, name)
    SELECT v_tenant, n
      FROM unnest(ARRAY['Pagamentos','Entregas','Cadastro','Devoluções','Produto','Geral']) n;

    -- O id de cada FAQ é capturado com RETURNING ... INTO, um por vez.
    -- Inserir cinco de uma vez e assumir que viraram os ids 1..5 dependia do
    -- RESTART IDENTITY do TRUNCATE — e `INSERT ... SELECT ... RETURNING` não
    -- garante correlação posicional entre linha de origem e linha retornada.
    FOR r IN SELECT * FROM (VALUES
        ('Entregas',   'Como rastrear meu pedido?',
         'Você acompanha o pedido em "Meus pedidos", no menu da sua conta. A página mostra o status atual e o código de rastreio da transportadora, atualizado a cada 24 horas.',
         9, 0.92),
        ('Pagamentos', 'Quais formas de pagamento são aceitas?',
         'Aceitamos cartão de crédito, débito, Pix e boleto. O Pix é confirmado na hora; o boleto leva até 2 dias úteis para compensar.',
         7, 0.91),
        ('Pagamentos', 'Como solicitar segunda via da fatura?',
         'Acesse "Financeiro" e clique em "2ª via". O documento é gerado com a data de vencimento atualizada e pode ser baixado em PDF.',
         6, 0.89),
        ('Devoluções', 'Prazo para devolução de produto',
         'Você tem até 7 dias corridos após o recebimento. O produto precisa estar sem uso e na embalagem original para que a devolução seja aceita.',
         5, 0.87),
        ('Cadastro',   'Como atualizar meus dados cadastrais?',
         'Vá em "Minha conta" > "Dados pessoais". Alterações de e-mail e telefone passam por confirmação antes de valer.',
         4, 0.90)
      ) AS s(category, question, answer, hits, score)
    LOOP
        -- Subquery escalar (e não JOIN): categoria ausente vira NULL em vez de
        -- zero linhas, o que deixaria v_faq NULL e quebraria a tradução.
        INSERT INTO faqs (tenant_id, category_id, canonical_language, status)
        VALUES (v_tenant,
                (SELECT id FROM categories WHERE tenant_id = v_tenant AND name = r.category),
                'pt-BR', 'active')
        RETURNING id INTO v_faq;

        INSERT INTO faq_translations (faq_id, language, question, answer, status, source_version)
        VALUES (v_faq, 'pt-BR', r.question, r.answer, 'approved', 1);

        -- created_at espalhado por ~3 semanas. Com tudo em CURRENT_TIMESTAMP o
        -- gráfico de série temporal virava um pico único num eixo de 30 dias.
        INSERT INTO interactions (tenant_id, session_id, user_query, matched_faq_id,
                                  interaction_type, was_answered, similarity_score,
                                  user_language, created_at)
        SELECT v_tenant, 'seed-acme-' || v_faq || '-' || gs, r.question, v_faq,
               'FAQ_ANSWERED', TRUE, r.score, 'pt-BR',
               CURRENT_TIMESTAMP - ((gs % 21) || ' days')::interval
          FROM generate_series(1, r.hits) gs;
    END LOOP;

    -- Perguntas sem resposta. cluster_id fica NULL porque SQL não calcula
    -- embedding; a CTE `legacy_rows` de findPendingQuestions existe exatamente
    -- para essas linhas, então a fila de curadoria nasce populada.
    FOR r IN SELECT * FROM (VALUES
        ('Vocês entregam em Portugal?', 8),
        ('Aceitam Pix parcelado?', 7),
        ('Posso trocar por outro modelo maior?', 6),
        ('Como emitir nota fiscal em nome da empresa?', 5),
        ('Existe programa de fidelidade?', 4)
      ) AS s(question, hits)
    LOOP
        INSERT INTO interactions (tenant_id, session_id, user_query, matched_faq_id,
                                  interaction_type, was_answered, user_language, created_at)
        SELECT v_tenant, 'seed-acme-u-' || gs, r.question, NULL,
               'UNANSWERED_BUSINESS', FALSE, 'pt-BR',
               CURRENT_TIMESTAMP - ((gs % 14) || ' days')::interval
          FROM generate_series(1, r.hits) gs;
    END LOOP;
END $$;

-- ===========================================================================
-- Tenant 2 — Clínica Vida (saúde)
--
-- Domínio, contagens e taxa de resposta diferentes de propósito: os dois
-- dashboards precisam divergir em todos os gráficos, senão o isolamento
-- "parece" funcionar só porque os dados são iguais.
-- ===========================================================================
DO $$
DECLARE
    v_tenant INT;
    v_faq    INT;
    r        RECORD;
BEGIN
    SELECT id INTO v_tenant FROM tenants WHERE slug = 'clinica-vida';

    INSERT INTO categories (tenant_id, name)
    SELECT v_tenant, n
      FROM unnest(ARRAY['Consultas','Exames','Convênios','Receitas','Vacinas','Geral']) n;

    FOR r IN SELECT * FROM (VALUES
        ('Consultas', 'Como agendar uma consulta?',
         'O agendamento é feito pelo portal do paciente, em "Agenda", ou pelo telefone da recepção. Escolha a especialidade e o profissional; a confirmação chega por SMS no mesmo dia.',
         12, 0.93),
        ('Exames',    'Preciso de jejum para o exame de sangue?',
         'Sim, o jejum padrão é de 8 horas para a maioria dos exames de sangue. Água pode ser ingerida normalmente, e medicamentos de uso contínuo devem ser mantidos salvo orientação médica.',
         11, 0.92),
        ('Convênios', 'Quais convênios são aceitos?',
         'Atendemos Unimed, Bradesco Saúde, SulAmérica e Amil. A cobertura varia por plano, então confirme a elegibilidade na recepção antes da consulta.',
         8, 0.90),
        ('Receitas',  'Como renovar uma receita de uso contínuo?',
         'Solicite a renovação pelo portal do paciente, em "Receitas". O médico responsável avalia em até 2 dias úteis e a receita digital fica disponível para download.',
         6, 0.88),
        ('Vacinas',   'A clínica aplica vacina da gripe?',
         'Sim, a vacina da gripe é aplicada sem necessidade de agendamento, de segunda a sexta, das 8h às 17h.',
         5, 0.91),
        ('Consultas', 'Posso cancelar uma consulta marcada?',
         'Pode. O cancelamento é feito pelo portal do paciente até 24 horas antes do horário marcado, sem cobrança.',
         3, 0.86)
      ) AS s(category, question, answer, hits, score)
    LOOP
        INSERT INTO faqs (tenant_id, category_id, canonical_language, status)
        VALUES (v_tenant,
                (SELECT id FROM categories WHERE tenant_id = v_tenant AND name = r.category),
                'pt-BR', 'active')
        RETURNING id INTO v_faq;

        INSERT INTO faq_translations (faq_id, language, question, answer, status, source_version)
        VALUES (v_faq, 'pt-BR', r.question, r.answer, 'approved', 1);

        INSERT INTO interactions (tenant_id, session_id, user_query, matched_faq_id,
                                  interaction_type, was_answered, similarity_score,
                                  user_language, created_at)
        SELECT v_tenant, 'seed-vida-' || v_faq || '-' || gs, r.question, v_faq,
               'FAQ_ANSWERED', TRUE, r.score, 'pt-BR',
               CURRENT_TIMESTAMP - ((gs % 25) || ' days')::interval
          FROM generate_series(1, r.hits) gs;
    END LOOP;

    FOR r IN SELECT * FROM (VALUES
        ('Vocês atendem pelo SUS?', 14),
        ('Tem atendimento pediátrico aos sábados?', 9),
        ('O estacionamento é gratuito para pacientes?', 5),
        ('Fazem exame de ressonância magnética?', 2)
      ) AS s(question, hits)
    LOOP
        INSERT INTO interactions (tenant_id, session_id, user_query, matched_faq_id,
                                  interaction_type, was_answered, user_language, created_at)
        SELECT v_tenant, 'seed-vida-u-' || gs, r.question, NULL,
               'UNANSWERED_BUSINESS', FALSE, 'pt-BR',
               CURRENT_TIMESTAMP - ((gs % 10) || ' days')::interval
          FROM generate_series(1, r.hits) gs;
    END LOOP;
END $$;

COMMIT;
