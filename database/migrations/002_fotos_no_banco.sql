-- =============================================================================
-- Empresta Aí — Migração 002: fotos enviadas passam a ficar no banco
-- -----------------------------------------------------------------------------
-- Antes, o upload gravava o arquivo no disco do servidor da API
-- (backend/uploads/items). Em hospedagens como o Render esse disco é apagado a
-- cada deploy/reinício, e as fotos sumiam. Agora os bytes ficam em item_photos
-- e a API continua servindo cada foto no mesmo caminho /uploads/items/<nome>.
--
-- Para bancos criados com uma versão anterior de schema.sql. Bancos novos já
-- nascem com a tabela (basta rodar schema.sql).
--
--   psql -U <usuario> -d emprestaai -v ON_ERROR_STOP=1 -f database/migrations/002_fotos_no_banco.sql
--
-- Seguro e idempotente: roda numa transação e pode ser executado de novo.
-- Fotos antigas que ainda existam no disco não são copiadas por este script;
-- reenvie-as pelo app (ou insira em item_photos) se precisar delas.
-- =============================================================================

\set ON_ERROR_STOP on

BEGIN;

CREATE TABLE IF NOT EXISTS item_photos (
    name          text        PRIMARY KEY CHECK (name ~ '^[0-9a-f]{32}\.(jpg|png|webp)$'),
    item_id       bigint      NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    content_type  text        NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    data          bytea       NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 20971520),  -- até 20 MB
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_item_photos_item_id ON item_photos (item_id);

COMMIT;
