# FAQ Chatbot Analytics

Chatbot de FAQ com Dashboard Analítico.

**Stack:** Node.js 22 (Express) · React + Vite + Tailwind CSS v4 · PostgreSQL 16 com `pgvector` · Ollama.

No ambiente de desenvolvimento, o Docker Compose sobe apenas **Postgres** e **Ollama**. A API e o frontend rodam localmente com live-reload.

---

## Pré-requisitos

- Node.js **>= 22.0.0** (`node -v`)
- Docker e Docker Compose

## 1. Suba a infraestrutura

Na raiz do projeto:

```bash
docker compose up -d
```

Isso inicia:

| Serviço    | Imagem                     | Porta   |
| ---------- | -------------------------- | ------- |
| `postgres` | `pgvector/pgvector:pg16`   | `5432`  |
| `ollama`   | `ollama/ollama:latest`     | `11434` |

O arquivo `backend/db/init.sql` é executado automaticamente na **primeira** inicialização do Postgres: habilita a extensão `vector` e cria a tabela `system_status` com uma linha de teste.

> Se você alterar o `init.sql` depois, recrie o volume para reexecutá-lo:
> `docker compose down -v && docker compose up -d`

Opcional — baixe um modelo no Ollama:

```bash
docker exec -it faq_ollama ollama pull llama3.2
```

## 2. Backend

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

API em `http://localhost:3000`. Teste a rota de saúde:

```bash
curl http://localhost:3000/health
```

Resposta esperada:

```json
{
  "status": "ok",
  "database": "connected",
  "message": "Database connected with pgvector active!",
  "checkedAt": "..."
}
```

## 3. Frontend

Em outro terminal:

```bash
cd frontend
npm install
npm run dev
```

App em `http://localhost:5173`. A tela consulta `http://localhost:3000/health` e exibe o status do backend e do banco.

---

## Estrutura

```
faq-chatbot-analytics/
├── docker-compose.yml
├── .gitignore
├── README.md
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── .env.example
│   ├── db/
│   │   └── init.sql
│   └── src/
│       └── app.js
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── vite.config.js
    ├── index.html
    └── src/
        ├── index.css
        ├── App.jsx
        └── main.jsx
```

## Comandos úteis

```bash
docker compose ps              # status dos containers
docker compose logs -f postgres
docker compose down            # para os containers
docker compose down -v         # para e apaga os volumes (reset do banco)
```
