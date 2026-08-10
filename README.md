# FAQ Chatbot Analytics

Chatbot corporativo de FAQ com painel administrativo e analytics. Um usuário faz uma pergunta em linguagem natural; o backend faz busca semântica (pgvector + embeddings do Ollama) sobre as FAQs aprovadas do tenant e devolve a resposta pré-aprovada correspondente, **verbatim** — nenhum LLM roda no caminho da resposta. Perguntas sem resposta confiável viram cluster na fila de curadoria — ali sim a IA do Ollama assiste o administrador com rascunhos e paráfrases, sempre atrás de revisão humana.

O schema é multi-idioma (`faq_translations` por idioma), mas hoje só `pt-BR` está habilitado: o idioma vem do corpo da requisição, não de detecção automática.

**Stack:** Node.js 22 (Express, TypeScript ESM) · React 18 + Vite + Tailwind v4 (TypeScript) · PostgreSQL 16 com `pgvector` · Ollama (LLM + embeddings).

---

## Pré-requisitos

- **Docker** e **Docker Compose v2** (obrigatório — banco, LLM e a stack empacotada rodam em containers).
- **Node.js >= 22** apenas se você quiser desenvolver com live-reload fora do Docker (`node -v`).

---

## Fluxo 1 — Subir a stack completa via Docker (`docker compose up`)

Do repo root:

```bash
export JWT_SECRET="$(openssl rand -base64 48)"   # obrigatório — sem default
docker compose up -d --build
```

O compose **não** traz um `JWT_SECRET` padrão: um segredo versionado seria a
chave de assinatura publicada no repositório, e qualquer pessoa poderia forjar
token de qualquer tenant. Sem a variável no ambiente, o `up` aborta com:

```
error while interpolating services.backend.environment.JWT_SECRET:
required variable JWT_SECRET is missing a value:
defina JWT_SECRET — gere com openssl rand -base64 48
```

Isso é comportamento esperado, não bug — exporte a variável e rode de novo.

`export` vale só para aquele terminal. Para não repetir a cada comando, grave num
`.env` na raiz — o Compose lê esse arquivo sozinho, e ele já está no `.gitignore`:

```bash
echo "JWT_SECRET=$(openssl rand -base64 48)" >> .env
```

Isso inicia **quatro** serviços:

| Serviço    | Container       | Porta host | Descrição                                       |
| ---------- | --------------- | ---------- | ----------------------------------------------- |
| `postgres` | `faq_postgres`  | `5432`     | PostgreSQL 16 + extensão `pgvector`             |
| `ollama`   | `faq_ollama`    | `11434`    | Runtime dos modelos LLM e de embeddings         |
| `backend`  | `faq_backend`   | `3000`     | API Express (build TypeScript em `dist/`)       |
| `frontend` | `faq_frontend`  | `5173`     | Vite build servido por `nginx:alpine` na 8080 → publicada em 5173 no host |

O `postgres` executa `backend/db/init.sql` na **primeira** inicialização do volume (habilita `vector`, cria as tabelas `faqs`, `faq_translations`, `faq_variations`, `interactions`, etc.). Se você editar o `init.sql` depois, precisa recriar o volume — ver **"Reset de banco"** abaixo.

### Baixe os modelos do Ollama (uma vez por volume)

```bash
docker exec -it faq_ollama ollama pull nomic-embed-text   # ~274 MB — embeddings 768d
docker exec -it faq_ollama ollama pull llama3.2           # ~2 GB — geração assistida ao curador
```

Sem `nomic-embed-text`, `npm run seed` e `POST /api/chat` falham. Sem `llama3.2`, o admin não recebe rascunhos gerados.

### Popular o banco com as FAQs de exemplo

```bash
docker exec faq_backend node dist/scripts/seed.js
```

Isso aplica `backend/db/seed.sql` (categorias + FAQs + traduções) e indexa cada FAQ no `pgvector` chamando o Ollama para gerar os embeddings.

### Testar

```bash
curl http://localhost:3000/health
# {"status":"ok","database":"connected", ...}
```

Abra o app em **http://localhost:5173**.

---

## Fluxo 2 — Desenvolvimento local (Postgres + Ollama em Docker, backend + frontend no host)

Só suba infra:

```bash
docker compose up -d postgres ollama
```

Baixe os modelos (uma vez):

```bash
docker exec -it faq_ollama ollama pull nomic-embed-text
docker exec -it faq_ollama ollama pull llama3.2
```

### Backend (novo terminal)

```bash
cd backend
cp .env.example .env
npm install
npm run seed          # opcional — só na primeira vez ou após reset do banco
npm run dev           # tsx watch — reinicia ao salvar
```

API em `http://localhost:3000`.

### Frontend (outro terminal)

```bash
cd frontend
cp .env.example .env   # opcional — só se a API não estiver em localhost:3000
npm install
npm run dev            # Vite --host em :5173
```

App em `http://localhost:5173`. O cliente aponta para `http://localhost:3000` — a mesma URL funciona tanto no Fluxo 1 (backend container publica na 3000) quanto no Fluxo 2 (backend host escuta na 3000). Entre com um dos logins da seção **"Acessos e rotas"**.

---

## Variáveis de ambiente

Definidas em `backend/.env.example`. Padrões batem com `docker-compose.yml`, então tudo "funciona" sem `.env` desde que os containers estejam de pé com os nomes padrão.

| Nome                  | Padrão                                                          | Descrição                                                    |
| --------------------- | --------------------------------------------------------------- | ------------------------------------------------------------ |
| `PORT`                | `3000`                                                          | Porta HTTP do Express.                                       |
| `PGHOST`              | `localhost` (host) / `postgres` (compose)                       | Host do Postgres.                                            |
| `PGPORT`              | `5432`                                                          | Porta do Postgres.                                           |
| `PGDATABASE`          | `faq_db`                                                        | Nome do banco.                                               |
| `PGUSER`              | `postgres`                                                      | Usuário do banco.                                            |
| `PGPASSWORD`          | `postgrespassword`                                              | Senha do banco (apenas dev — troque para produção).          |
| `DATABASE_URL`        | Deriva das `PG*` acima                                          | Connection string usada pelo `pg` pool. Se setada, vence.    |
| `OLLAMA_BASE_URL`     | `http://localhost:11434` (host) / `http://ollama:11434` (compose) | Endpoint do Ollama.                                        |
| `OLLAMA_MODEL`        | `llama3.2`                                                      | Modelo de chat usado pelo curador.                           |
| `OLLAMA_EMBED_MODEL`  | `nomic-embed-text`                                              | Modelo de embeddings (vetor 768d, tem que casar com o schema). |
| `OLLAMA_TIMEOUT_MS`   | `300000`                                                        | Timeout do modelo de **chat** (curadoria). Esperar minutos ali é aceitável. |
| `OLLAMA_EMBED_TIMEOUT_MS` | `15000`                                                     | Timeout do **embedding** — única chamada Ollama no hot path do chat. Separado de propósito: sem limite curto, um Ollama travado deixa o `POST /api/chat` pendurado e acumula sockets. |
| `CORS_ORIGIN`         | `http://localhost:5173`                                         | Origin permitida para o CORS do Express.                     |
| `NODE_ENV`            | `development`                                                   | Setado como `production` no container do backend.            |
| `JWT_SECRET`          | `dev-insecure-jwt-secret-change-me-please` (só fora de produção) | Chave HS256. **Sem padrão no compose** — o `up` aborta sem ela. Em produção o boot recusa o valor de dev e menos de 32 caracteres. Gere com `openssl rand -base64 48`. |
| `JWT_EXPIRES_IN_SECONDS` | `28800`                                                      | Validade do token (8h).                                      |
| `SEED_ADMIN_PASSWORD` | `123456`                                                        | Senha dos admins criados por `npm run seed`.                 |

O compose file também aceita `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` para reconfigurar credenciais em ambos `postgres` e `backend` de uma vez.

`JWT_SECRET` é a única variável **obrigatória** no Fluxo 1. Não existe padrão versionado porque um segredo no repositório é a chave de assinatura de produção publicada: com ela qualquer pessoa forja um token válido para qualquer tenant. No Fluxo 2 o valor de desenvolvimento em `.env.example` basta (`NODE_ENV=development`).

### Frontend (`frontend/.env.example`)

| Nome                 | Padrão                  | Descrição                                  |
| -------------------- | ----------------------- | ------------------------------------------ |
| `VITE_API_BASE_URL`  | `http://localhost:3000` | Base da API consumida por `src/api/client.ts`. |

O Vite embute essa variável em **build time**. Passá-la por `environment:` no compose não teria efeito nenhum — o bundle já foi gerado —, então o `docker-compose.yml` a entrega como **build arg** do serviço `frontend`. Mudar o valor exige `docker compose up -d --build frontend`, não um restart.

---

## Acessos e rotas

O `seed` cria dois tenants independentes, cada um com seu admin, seu bot e seu conjunto de FAQs — é o que permite verificar isolamento multi-tenant sem forjar dados.

| Tenant         | Login admin        | Bot                       | Domínio             | Chat público          |
| -------------- | ------------------ | ------------------------- | ------------------- | --------------------- |
| `acme-shop`    | `danilo@admin.com` | **Nina** · amigável · fem. | e-commerce, 5 FAQs  | `/chat/acme-shop`     |
| `clinica-vida` | `giulia@admin.com` | **Théo** · técnico · masc. | clínica, 6 FAQs     | `/chat/clinica-vida`  |

Senha dos dois: `123456` (override com `SEED_ADMIN_PASSWORD` antes de rodar o seed).

| Rota                                        | Acesso        | O que é                                            |
| ------------------------------------------- | ------------- | -------------------------------------------------- |
| `/chat`                                     | público       | seletor de tenant                                   |
| `/chat/:slug`                               | público       | chat do tenant; `?` abre o menu de perguntas publicadas |
| `/login`                                    | público       | e-mail + senha                                      |
| `/admin`                                    | autenticado   | dashboard (métricas e gráficos)                     |
| `/admin/chat`                               | autenticado   | chat do curador; `/` abre os comandos               |
| `/admin/settings`                           | autenticado   | persona do bot (nome, gênero, personalidade, idiomas) |

No `/admin/chat` o `/` abre três comandos: `/pendentes` (fila de não respondidas), `/respostas` (FAQs publicadas) e `/faq` (submenu com as perguntas publicadas, para testar o que o visitante recebe). O tenant vem sempre do JWT — nunca do slug na URL.

---

## Comandos

### Backend (`cd backend`)

```bash
npm run dev             # tsx watch src/index.ts
npm run build           # tsc → dist/
npm start               # node dist/index.js
npm run typecheck       # tsc --noEmit
npm run seed            # tsx src/scripts/seed.ts (dentro do container: node dist/scripts/seed.js)
npm run lint            # eslint .
npm run lint:fix        # eslint . --fix
npm run format          # prettier --write .
npm run format:check    # prettier --check .
npm test                # vitest run (single pass)
npm run test:watch      # vitest watch
```

### Frontend (`cd frontend`)

```bash
npm run dev             # vite (--host)
npm run build           # tsc --noEmit && vite build
npm run preview         # vite preview
npm run typecheck       # tsc --noEmit
npm run lint            # eslint .
npm run lint:fix        # eslint . --fix
npm run format          # prettier --write .
npm run format:check    # prettier --check .
npm test                # vitest run
npm run test:watch      # vitest watch
```

### Compose

```bash
docker compose ps                                            # status
docker compose logs -f backend                               # logs do backend
docker compose logs -f postgres                              # logs do banco
docker compose down                                          # para tudo (mantém volumes)
docker compose down -v                                       # WIPE de postgres_data + ollama_data
docker compose up -d --build backend frontend                # rebuild só do app
docker exec -it faq_postgres psql -U postgres -d faq_db      # cliente psql
docker exec faq_ollama ollama list                           # lista modelos instalados
```

### Reset de banco (sem perder os modelos do Ollama)

```bash
docker compose down
docker volume rm faq-chatbot-analytics_postgres_data
docker compose up -d
docker exec faq_backend node dist/scripts/seed.js
```

---

## Estrutura do repositório

```
faq-chatbot-analytics/
├── docker-compose.yml          # postgres + ollama + backend + frontend
├── README.md
├── CLAUDE.md                   # guia interno de arquitetura + convenções
├── .claude/rules/              # regras obrigatórias (design system, i18n, testes, error handling)
├── backend/
│   ├── Dockerfile              # build TS → runtime com node dist/index.js
│   ├── package.json            # ESM, Node >= 22
│   ├── tsconfig.json           # NodeNext, strict
│   ├── vitest.config.ts        # environment: node
│   ├── .env.example
│   ├── db/
│   │   ├── init.sql            # schema (pgvector + tabelas)
│   │   └── seed.sql            # categorias + FAQs + traduções de exemplo
│   └── src/
│       ├── index.ts            # boot (dotenv/config, migrations, app.listen)
│       ├── config/             # env, db pool, migrate
│       ├── scripts/seed.ts     # aplica seed.sql + indexa no pgvector
│       ├── api/                # server, routes, controllers, middlewares, utils
│       └── modules/
│           ├── ai/             # guardrails, llm, ollama-client, retrieval, prompts
│           ├── auth/           # jwt, bcrypt, login
│           ├── curator/        # draft/approve/pending
│           ├── dashboard/      # métricas + agregações
│           ├── errors/         # InvalidInputError (campo obrigatório ausente → 422)
│           ├── faq/            # service + repository (faqs / translations / variations)
│           ├── interactions/   # log de perguntas para analytics
│           ├── settings/       # persona do bot por tenant
│           ├── tenants/        # TenantId, resolução por slug
│           └── unanswered/     # clusters da fila + reconciliação
└── frontend/
    ├── Dockerfile              # vite build → nginx:alpine na 8080
    ├── package.json            # React 18, Vite 5, Tailwind v4
    ├── vite.config.ts
    ├── vitest.config.ts        # environment: jsdom
    ├── .env.example            # VITE_API_BASE_URL (build time)
    ├── index.html
    └── src/
        ├── main.tsx            # entry
        ├── App.tsx             # router
        ├── api/                # client.ts + authToken, chat, curator, dashboard, faqs, settings, auth, tenants
        ├── components/         # AdminLayout, PublicLayout, Sidebar, Topbar, AccountMenu, RequireAuth
        │   ├── chat/           # cards do stream (pendentes, FAQs, sugestões, confirmar, CTA)
        │   ├── dashboard/      # MetricCard, QuestionList, gráficos Recharts
        │   ├── settings/       # BotNameField, OptionCardGroup, LanguageList, SyncButton, ...
        │   └── tenant/         # TenantList + skeleton
        ├── hooks/              # useAuth, useChat, useTheme, useChartTokens, chatCommands
        ├── i18n/               # index.tsx (Provider + t) · fill.ts · translations/<locale>.ts
        ├── pages/              # Chat, UserChat, TenantPicker, Login, Dashboard, Settings
        ├── styles/theme.css    # tokens (design system — não hardcode cor)
        ├── index.css           # @import "tailwindcss";
        └── test/               # setup.ts (jest-dom) + render.tsx (wrappers de provider)
```
