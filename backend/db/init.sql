-- Habilita a extensão pgvector (necessário para a busca semântica)
CREATE EXTENSION IF NOT EXISTS vector;

-- ===========================================================================
-- 0. Multi-tenancy — tenants e usuários
--
-- Todo dado de negócio pertence a um tenant. As FKs `tenant_id` são SEMPRE
-- ON DELETE CASCADE: é isso que permite ao seed se substituir com um único
-- `DELETE FROM tenants WHERE slug IN (...)` em vez de um TRUNCATE global,
-- que apagaria os dados de todos os outros tenants.
-- ===========================================================================
CREATE TABLE IF NOT EXISTS tenants (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(60) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- E-mail é único GLOBALMENTE, não por tenant: o formulário de login não tem
-- seletor de empresa, então o e-mail precisa resolver para exatamente um user.
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    tenant_id INT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email VARCHAR(160) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'admin',
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT users_role_check CHECK (role IN ('admin'))
);

CREATE INDEX IF NOT EXISTS idx_users_tenant ON users (tenant_id);

-- Tipos customizados (ENUMs) — idempotentes
DO $$ BEGIN
    CREATE TYPE interaction_type_enum AS ENUM (
        'GREETING',
        'IDENTITY',
        'FAQ_ANSWERED',
        'UNANSWERED_BUSINESS',
        'OUT_OF_SCOPE'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Volume antigo já tem o tipo sem 'IDENTITY' — o CREATE acima não roda lá.
-- PG12+ aceita ADD VALUE dentro de transação desde que o valor não seja usado
-- na mesma transação, e aqui ele só é declarado.
ALTER TYPE interaction_type_enum ADD VALUE IF NOT EXISTS 'IDENTITY' AFTER 'GREETING';

DO $$ BEGIN
    CREATE TYPE faq_status_enum AS ENUM (
        'active',
        'draft'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE translation_status_enum AS ENUM (
        'approved',
        'draft',
        'stale'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. Categorias
--
-- O UNIQUE(name) global impedia duas empresas de terem uma categoria
-- "Pagamentos" cada uma. A unicidade agora é por (tenant_id, name).
CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    tenant_id INT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL
);

-- Reparos para volumes criados antes do multi-tenant. Em base nova são no-op.
-- O nome auto-gerado pelo PG para um UNIQUE de coluna é <tabela>_<coluna>_key.
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_key;
ALTER TABLE categories
    ADD COLUMN IF NOT EXISTS tenant_id INT REFERENCES tenants(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_tenant_name
ON categories (tenant_id, name);

-- Alvo do FK composto de faqs (mais abaixo): impede o tenant A de pendurar
-- uma FAQ na categoria do tenant B.
CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_id_tenant
ON categories (id, tenant_id);

-- 2. FAQs (agregador — sem question/answer, apenas metadados)
CREATE TABLE IF NOT EXISTS faqs (
    id SERIAL PRIMARY KEY,
    tenant_id INT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    category_id INT REFERENCES categories(id) ON DELETE SET NULL,
    canonical_language VARCHAR(10) NOT NULL DEFAULT 'pt-BR',
    status faq_status_enum DEFAULT 'active',
    source_version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE faqs
    ADD COLUMN IF NOT EXISTS tenant_id INT REFERENCES tenants(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_faqs_tenant ON faqs (tenant_id);

-- 3. Traduções (question + answer por idioma, fonte da verdade da resposta)
--
-- SEM tenant_id de propósito: a tabela só é alcançada via JOIN em `faqs`, então
-- o filtro é `f.tenant_id = $n` a custo zero e não existe coluna denormalizada
-- para dessincronizar. A PK segue (faq_id, language) — o ON CONFLICT de
-- `saveTranslation` continua válido sem mudança.
CREATE TABLE IF NOT EXISTS faq_translations (
    faq_id INT NOT NULL REFERENCES faqs(id) ON DELETE CASCADE,
    language VARCHAR(10) NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    status translation_status_enum NOT NULL DEFAULT 'draft',
    source_version INT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (faq_id, language)
);

-- answer_short foi descontinuado — chat entrega apenas a resposta completa.
-- DROP é idempotente para bancos criados na versão anterior do schema.
ALTER TABLE faq_translations
    DROP COLUMN IF EXISTS answer_short;

CREATE INDEX IF NOT EXISTS idx_faq_translations_lang_status
ON faq_translations (language, status);

-- 4. Variações Semânticas (paráfrases por idioma, boost de retrieval)
-- Dimensão bate com nomic-embed-text (Ollama) = 768.
-- Recria a tabela se a dimensão gravada não bater com a esperada.
--
-- Também SEM tenant_id: sempre alcançada via faq_id. As escritas usam um
-- guard `EXISTS (SELECT 1 FROM faqs WHERE id = $1 AND tenant_id = $n)`.
DO $$
DECLARE
    current_type text;
BEGIN
    SELECT format_type(a.atttypid, a.atttypmod) INTO current_type
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
     WHERE c.relname = 'faq_variations'
       AND a.attname = 'embedding'
       AND NOT a.attisdropped;

    IF current_type IS NOT NULL AND current_type <> 'vector(768)' THEN
        RAISE NOTICE 'Recriando faq_variations (dim atual %, esperada vector(768))', current_type;
        DROP TABLE faq_variations CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS faq_variations (
    id SERIAL PRIMARY KEY,
    faq_id INT NOT NULL REFERENCES faqs(id) ON DELETE CASCADE,
    language VARCHAR(10) NOT NULL,
    variation_text TEXT NOT NULL,
    embedding vector(768),
    FOREIGN KEY (faq_id, language) REFERENCES faq_translations(faq_id, language) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_faq_variations_hnsw
ON faq_variations USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_faq_variations_lang
ON faq_variations (language);

-- 5. Histórico de Interações
CREATE TABLE IF NOT EXISTS interactions (
    id SERIAL PRIMARY KEY,
    tenant_id INT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    session_id VARCHAR(100) NOT NULL,
    user_query TEXT NOT NULL,
    matched_faq_id INT REFERENCES faqs(id) ON DELETE SET NULL,
    interaction_type interaction_type_enum NOT NULL DEFAULT 'FAQ_ANSWERED',
    similarity_score FLOAT,
    was_answered BOOLEAN NOT NULL DEFAULT FALSE,
    user_language VARCHAR(10) DEFAULT 'pt-BR',
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE interactions
    ADD COLUMN IF NOT EXISTS tenant_id INT REFERENCES tenants(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_interactions_tenant_created
ON interactions (tenant_id, created_at);

CREATE INDEX IF NOT EXISTS idx_interactions_tenant_answer
ON interactions (tenant_id, was_answered);

-- 6. Clusters de perguntas sem resposta (fila de curadoria semântica)
--
-- Agrupar por texto normalizado só junta quem digitou os mesmos caracteres.
-- "Entregam em Portugal?" e "Fazem entrega pra Portugal?" viravam duas linhas
-- na fila e o curador respondia duas vezes. O cluster agrupa por significado:
-- o vetor da pergunta (que o chat JÁ calculou para a busca) é comparado com os
-- clusters abertos e anexado ao mais próximo acima do limiar.
DO $$ BEGIN
    CREATE TYPE cluster_status_enum AS ENUM (
        'open',
        'resolved'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Mesma proteção de dimensão usada em faq_variations.
DO $$
DECLARE
    current_type text;
BEGIN
    SELECT format_type(a.atttypid, a.atttypmod) INTO current_type
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
     WHERE c.relname = 'unanswered_clusters'
       AND a.attname = 'embedding'
       AND NOT a.attisdropped;

    IF current_type IS NOT NULL AND current_type <> 'vector(768)' THEN
        RAISE NOTICE 'Recriando unanswered_clusters (dim atual %, esperada vector(768))', current_type;
        DROP TABLE unanswered_clusters CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS unanswered_clusters (
    id SERIAL PRIMARY KEY,
    tenant_id INT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    language VARCHAR(10) NOT NULL,
    representative_text TEXT NOT NULL,
    embedding vector(768),
    status cluster_status_enum NOT NULL DEFAULT 'open',
    resolved_by_faq_id INT REFERENCES faqs(id) ON DELETE SET NULL,
    hit_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE unanswered_clusters
    ADD COLUMN IF NOT EXISTS tenant_id INT REFERENCES tenants(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_unanswered_clusters_hnsw
ON unanswered_clusters USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_clusters_tenant_status
ON unanswered_clusters (tenant_id, status, language);

-- Substituído por idx_clusters_tenant_status (prefixo sem tenant não serve).
DROP INDEX IF EXISTS idx_unanswered_clusters_status;

-- Liga cada interação sem resposta ao seu cluster. NULL = interação antiga,
-- anterior ao clustering — a fila ainda a mostra pelo agrupamento textual.
ALTER TABLE interactions
    ADD COLUMN IF NOT EXISTS cluster_id INT REFERENCES unanswered_clusters(id) ON DELETE SET NULL;

-- O guard de dimensão acima faz `DROP TABLE unanswered_clusters CASCADE`, que
-- leva junto a FK de interactions.cluster_id. O ADD COLUMN IF NOT EXISTS não a
-- recria (a coluna continua existindo), então a FK sumia em silêncio. Este
-- bloco a recoloca checando o catálogo em vez da coluna.
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'interactions_cluster_fk'
    ) THEN
        ALTER TABLE interactions
            ADD CONSTRAINT interactions_cluster_fk
            FOREIGN KEY (cluster_id) REFERENCES unanswered_clusters(id) ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_interactions_cluster
ON interactions (cluster_id);

-- 7. Telemetria de IA e Custos (FinOps)
--
-- Removida: nenhuma linha de código lê ou escreve nela. Uma tabela sem
-- tenant_id dentro de um banco multi-tenant é um convite a escrita sem escopo.
DROP TABLE IF EXISTS token_logs;

-- 8. Configuração do chatbot (persona + idiomas falados)
--
-- Uma linha POR TENANT (PK = tenant_id). A persona NÃO reescreve resposta de
-- FAQ — o hot path continua retrieval-only. Ela define apenas os textos que o
-- bot fala por conta própria (saudação, identidade, fallback), onde não existe
-- conteúdo curado para devolver verbatim.
DO $$ BEGIN
    CREATE TYPE bot_personality_enum AS ENUM (
        'friendly',
        'formal',
        'objective',
        'technical'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE bot_gender_enum AS ENUM (
        'neutral',
        'female',
        'male'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS bot_settings (
    tenant_id INT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(60) NOT NULL DEFAULT 'Assistente',
    personality bot_personality_enum NOT NULL DEFAULT 'friendly',
    gender bot_gender_enum NOT NULL DEFAULT 'neutral',
    -- Idiomas que o bot fala. Hoje só 'pt-BR' está disponível; a coluna já é
    -- lista para que habilitar um novo idioma seja dado, não migração.
    languages TEXT[] NOT NULL DEFAULT ARRAY['pt-BR'],
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ===========================================================================
-- 9. Adoção de dados legados (volume criado antes do multi-tenant)
--
-- Cria o tenant 'legado' SOMENTE se existir linha órfã. Base nova nunca cria.
-- Precisa rodar depois de todos os ADD COLUMN e antes de qualquer SET NOT NULL.
-- ===========================================================================
DO $$
DECLARE
    legacy_id INT;
    has_legacy_bot_settings BOOLEAN;
BEGIN
    has_legacy_bot_settings := EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'bot_settings'
           AND column_name = 'id'
    );

    IF EXISTS (SELECT 1 FROM categories          WHERE tenant_id IS NULL)
    OR EXISTS (SELECT 1 FROM faqs                WHERE tenant_id IS NULL)
    OR EXISTS (SELECT 1 FROM interactions        WHERE tenant_id IS NULL)
    OR EXISTS (SELECT 1 FROM unanswered_clusters WHERE tenant_id IS NULL)
    OR has_legacy_bot_settings
    THEN
        RAISE NOTICE 'Dados sem tenant encontrados — adotando no tenant "legado".';

        INSERT INTO tenants (slug, name) VALUES ('legado', 'Base legada')
            ON CONFLICT (slug) DO NOTHING;
        SELECT id INTO legacy_id FROM tenants WHERE slug = 'legado';

        UPDATE categories          SET tenant_id = legacy_id WHERE tenant_id IS NULL;
        UPDATE faqs                SET tenant_id = legacy_id WHERE tenant_id IS NULL;
        UPDATE interactions        SET tenant_id = legacy_id WHERE tenant_id IS NULL;
        UPDATE unanswered_clusters SET tenant_id = legacy_id WHERE tenant_id IS NULL;
    END IF;
END $$;

-- Migra bot_settings da linha única (id = 1) para chave por tenant.
-- Auto-desliga: depois de rodar, a coluna `id` não existe mais.
DO $$
DECLARE
    legacy_id INT;
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'bot_settings'
           AND column_name = 'id'
    ) THEN
        SELECT id INTO legacy_id FROM tenants WHERE slug = 'legado';

        ALTER TABLE bot_settings DROP CONSTRAINT IF EXISTS bot_settings_singleton;
        ALTER TABLE bot_settings ADD COLUMN IF NOT EXISTS tenant_id INT;

        UPDATE bot_settings SET tenant_id = legacy_id WHERE tenant_id IS NULL;
        -- Sem tenant legado a linha era só defaults sem dono: descarta.
        DELETE FROM bot_settings WHERE tenant_id IS NULL;

        ALTER TABLE bot_settings DROP CONSTRAINT IF EXISTS bot_settings_pkey;
        ALTER TABLE bot_settings DROP COLUMN id;
        ALTER TABLE bot_settings ALTER COLUMN tenant_id SET NOT NULL;
        ALTER TABLE bot_settings ADD CONSTRAINT bot_settings_pkey PRIMARY KEY (tenant_id);
        ALTER TABLE bot_settings ADD CONSTRAINT bot_settings_tenant_fk
            FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
    END IF;
END $$;

-- SET NOT NULL só nas colunas que ainda estão nullable. Um ALTER incondicional
-- pegaria ACCESS EXCLUSIVE em toda tabela a cada boot do backend.
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT table_name FROM information_schema.columns
         WHERE table_schema = 'public'
           AND column_name = 'tenant_id'
           AND is_nullable = 'YES'
           AND table_name IN ('categories', 'faqs', 'interactions', 'unanswered_clusters')
    LOOP
        EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET NOT NULL', r.table_name);
    END LOOP;
END $$;

-- Impede que uma FAQ do tenant A aponte para categoria do tenant B.
-- A lista de colunas no SET NULL exige PG >= 15 (compose usa pg16); sem ela o
-- SET NULL zeraria tenant_id, que é NOT NULL, e todo DELETE de categoria
-- falharia. Degrada para NOTICE em servidores mais antigos.
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'faqs_category_tenant_fk'
    ) THEN
        BEGIN
            ALTER TABLE faqs
                ADD CONSTRAINT faqs_category_tenant_fk
                FOREIGN KEY (category_id, tenant_id) REFERENCES categories (id, tenant_id)
                ON DELETE SET NULL (category_id);
        EXCEPTION WHEN others THEN
            RAISE NOTICE 'faqs_category_tenant_fk não aplicada (%). Requer PG >= 15.', SQLERRM;
        END;
    END IF;
END $$;

-- Migração idempotente: converte colunas TIMESTAMP (sem tz) para TIMESTAMPTZ,
-- assumindo que valores existentes já estão em UTC (default do container).
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT table_name, column_name
          FROM information_schema.columns
         WHERE table_schema = 'public'
           AND data_type = 'timestamp without time zone'
           AND table_name IN ('faqs', 'faq_translations', 'interactions')
    LOOP
        EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE TIMESTAMPTZ USING %I AT TIME ZONE ''UTC''',
            r.table_name, r.column_name, r.column_name
        );
    END LOOP;
END $$;
