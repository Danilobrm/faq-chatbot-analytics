-- Habilita a extensão pgvector
CREATE EXTENSION IF NOT EXISTS vector;

-- Tabela de status usada para validar a conexão com o banco
CREATE TABLE IF NOT EXISTS system_status (
    id SERIAL PRIMARY KEY,
    status_message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_status (status_message)
VALUES ('Database connected with pgvector active!');
