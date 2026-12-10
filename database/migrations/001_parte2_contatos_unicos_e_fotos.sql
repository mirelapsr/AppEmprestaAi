-- =============================================================================
-- Empresta Aí — Migração 001 (Parte 2): dados únicos de contatos e fotos enviadas
-- -----------------------------------------------------------------------------
-- Para bancos criados com uma versão anterior de schema.sql. Bancos novos já
-- nascem com tudo isto (basta rodar schema.sql).
--
--   psql -U <usuario> -d emprestaai -v ON_ERROR_STOP=1 -f database/migrations/001_parte2_contatos_unicos_e_fotos.sql
--
-- Seguro e idempotente:
--   * roda numa única transação (se algo falhar, nada muda);
--   * pode ser executado de novo sem efeito colateral;
--   * se houver duplicidades já gravadas, PARA com uma lista do que corrigir,
--     em vez de apagar ou fundir dados por conta própria.
-- =============================================================================

SET client_encoding = 'UTF8';
\set ON_ERROR_STOP on

BEGIN;

-- 1. Nova coluna opcional --------------------------------------------------------
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS cpf text;

-- 2. Normalização dos dados existentes (mesma regra da API) -----------------------
UPDATE contacts SET email = NULLIF(lower(btrim(email)), '')
 WHERE email IS NOT NULL AND email IS DISTINCT FROM NULLIF(lower(btrim(email)), '');

UPDATE contacts SET phone = regexp_replace(phone, '[^0-9]', '', 'g')
 WHERE phone IS NOT NULL AND phone ~ '[^0-9]';

UPDATE contacts SET cpf = NULLIF(regexp_replace(cpf, '[^0-9]', '', 'g'), '')
 WHERE cpf IS NOT NULL AND cpf ~ '[^0-9]';

-- users.email já é único por lower(email); só padroniza o valor gravado.
UPDATE users SET email = lower(btrim(email)) WHERE email <> lower(btrim(email));

-- 3. Duplicidades já existentes: aborta com relatório --------------------------------
DO $$
DECLARE
    r        record;
    problems text := '';
BEGIN
    FOR r IN
        SELECT 'telefone' AS campo, user_id, phone AS valor, string_agg(id::text || ' ' || name, ', ' ORDER BY id) AS contatos
          FROM contacts WHERE phone IS NOT NULL GROUP BY user_id, phone HAVING count(*) > 1
        UNION ALL
        SELECT 'e-mail', user_id, lower(email), string_agg(id::text || ' ' || name, ', ' ORDER BY id)
          FROM contacts WHERE email IS NOT NULL GROUP BY user_id, lower(email) HAVING count(*) > 1
        UNION ALL
        SELECT 'CPF', user_id, cpf, string_agg(id::text || ' ' || name, ', ' ORDER BY id)
          FROM contacts WHERE cpf IS NOT NULL GROUP BY user_id, cpf HAVING count(*) > 1
    LOOP
        problems := problems || format(E'\n  - %s %s (dono %s): contatos %s', r.campo, r.valor, r.user_id, r.contatos);
    END LOOP;

    IF problems <> '' THEN
        RAISE EXCEPTION 'Há contatos duplicados; nada foi alterado.%', problems
            USING HINT = 'Edite ou arquive/anonimize os contatos repetidos e rode a migração novamente.';
    END IF;
END;
$$;

-- 4. Validação de CPF no banco -----------------------------------------------------
-- CPF: 11 dígitos (sem máscara) com dígitos verificadores válidos.
CREATE OR REPLACE FUNCTION ea_cpf_valido(cpf text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    soma  int;
    dv    int;
    n     int;
BEGIN
    IF cpf IS NULL OR cpf !~ '^[0-9]{11}$' OR cpf ~ '^(.)\1{10}$' THEN
        RETURN false;
    END IF;
    FOR n IN 9..10 LOOP
        soma := 0;
        FOR i IN 1..n LOOP
            soma := soma + substr(cpf, i, 1)::int * (n + 2 - i);
        END LOOP;
        dv := (soma * 10) % 11 % 10;
        IF dv <> substr(cpf, n + 1, 1)::int THEN
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END;
$$;

ALTER TABLE contacts DROP CONSTRAINT IF EXISTS ck_contacts_cpf;
ALTER TABLE contacts ADD  CONSTRAINT ck_contacts_cpf CHECK (cpf IS NULL OR ea_cpf_valido(cpf));

-- 5. Telefone só com dígitos (10 ou 11) -------------------------------------------
-- NOT VALID: vale para toda gravação nova, sem travar a migração por causa de
-- telefones antigos curtos (a versão anterior aceitava 8 dígitos). Em seguida
-- tenta validar o legado; se houver telefones fora do padrão, só avisa.
ALTER TABLE contacts DROP CONSTRAINT IF EXISTS ck_contacts_phone_digits;
ALTER TABLE contacts ADD  CONSTRAINT ck_contacts_phone_digits
    CHECK (phone IS NULL OR phone ~ '^[0-9]{10,11}$') NOT VALID;

DO $$
DECLARE
    lista text;
BEGIN
    SELECT string_agg(format('%s %s (%s)', id, name, phone), ', ' ORDER BY id) INTO lista
      FROM contacts WHERE phone IS NOT NULL AND phone !~ '^[0-9]{10,11}$';
    IF lista IS NULL THEN
        ALTER TABLE contacts VALIDATE CONSTRAINT ck_contacts_phone_digits;
    ELSE
        RAISE WARNING 'Telefones fora do padrão (DDD + 8/9 dígitos): %. Corrija-os pela tela de Contatos; '
                      'depois rode: ALTER TABLE contacts VALIDATE CONSTRAINT ck_contacts_phone_digits;', lista;
    END IF;
END;
$$;

-- 6. LGPD: contato anonimizado também não guarda CPF -------------------------------
ALTER TABLE contacts DROP CONSTRAINT IF EXISTS ck_contacts_lgpd;
ALTER TABLE contacts ADD  CONSTRAINT ck_contacts_lgpd CHECK (
    (anonymized_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> '')
    OR
    (anonymized_at IS NOT NULL AND name = 'Contato Removido'
         AND phone IS NULL AND email IS NULL AND cpf IS NULL)
);

CREATE OR REPLACE FUNCTION anonymize_contact(p_contact_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE contacts
       SET name          = 'Contato Removido',
           phone         = NULL,
           email         = NULL,
           cpf           = NULL,
           archived      = true,       -- não pode mais ser escolhido em novos empréstimos
           anonymized_at = COALESCE(anonymized_at, now())
     WHERE id = p_contact_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contato % não encontrado.', p_contact_id USING ERRCODE = 'no_data_found';
    END IF;
END;
$$;

-- 7. Índices únicos por Dono ---------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS ux_contacts_user_phone ON contacts (user_id, phone);
CREATE UNIQUE INDEX IF NOT EXISTS ux_contacts_user_email ON contacts (user_id, lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS ux_contacts_user_cpf   ON contacts (user_id, cpf);

-- 8. Fotos: URL externa ou arquivo enviado pelo upload ---------------------------------
-- NOT VALID + validação guardada: URLs antigas fora do padrão geram aviso, não erro.
ALTER TABLE items DROP CONSTRAINT IF EXISTS ck_items_photo_url;
ALTER TABLE items ADD  CONSTRAINT ck_items_photo_url CHECK (
    photo_url IS NULL
    OR photo_url ~* '^https?://'
    OR photo_url ~ '^/uploads/items/[0-9a-f]{32}\.(jpg|png|webp)$'
) NOT VALID;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM items
                WHERE photo_url IS NOT NULL
                  AND photo_url !~* '^https?://'
                  AND photo_url !~ '^/uploads/items/[0-9a-f]{32}\.(jpg|png|webp)$') THEN
        RAISE WARNING 'Há objetos com foto em endereço fora do padrão; edite-os e depois rode: '
                      'ALTER TABLE items VALIDATE CONSTRAINT ck_items_photo_url;';
    ELSE
        ALTER TABLE items VALIDATE CONSTRAINT ck_items_photo_url;
    END IF;
END;
$$;

COMMIT;
