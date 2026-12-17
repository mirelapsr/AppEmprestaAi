-- =============================================================================
-- Empresta Aí — Esquema do banco de dados (PostgreSQL 13+)
-- -----------------------------------------------------------------------------
-- Modela as entidades da especificação (README.md, seção 8) e protege no banco
-- as regras de negócio RN01–RN17 que podem ser garantidas de forma declarativa
-- (CHECK, UNIQUE, FK) ou por triggers de integridade.
--
-- Convenções:
--   * Fuso de referência oficial: America/Sao_Paulo (RN06, RN08, casos de borda).
--     Datas de negócio (saída, prazo, devolução) são DATE no calendário de Brasília;
--     instantes técnicos são TIMESTAMPTZ.
--   * Domínios de valores em TEXT + CHECK (fácil evolução, mensagens claras).
--   * Script idempotente: recria o esquema do zero.
-- =============================================================================

SET client_encoding = 'UTF8';

BEGIN;

DROP TABLE IF EXISTS reminders            CASCADE;
DROP TABLE IF EXISTS history_adjustments  CASCADE;
DROP TABLE IF EXISTS loan_renewals        CASCADE;
DROP TABLE IF EXISTS loans                CASCADE;
DROP TABLE IF EXISTS item_photos          CASCADE;
DROP TABLE IF EXISTS items                CASCADE;
DROP TABLE IF EXISTS contacts             CASCADE;
DROP TABLE IF EXISTS users                CASCADE;
DROP VIEW  IF EXISTS v_loans              CASCADE;

-- -----------------------------------------------------------------------------
-- Funções utilitárias de calendário (America/Sao_Paulo)
-- -----------------------------------------------------------------------------

-- "Hoje" no calendário de Brasília, independente do fuso da sessão ou do Dono.
CREATE OR REPLACE FUNCTION ea_today() RETURNS date
LANGUAGE sql STABLE AS $$
    SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date;
$$;

-- Converte um instante qualquer para a data de calendário de Brasília.
CREATE OR REPLACE FUNCTION ea_local_date(ts timestamptz) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
    SELECT (ts AT TIME ZONE 'America/Sao_Paulo')::date;
$$;

-- Instante exato do vencimento: 23:59:59 do dia do prazo em Brasília (RN06).
CREATE OR REPLACE FUNCTION ea_deadline(due date) RETURNS timestamptz
LANGUAGE sql IMMUTABLE AS $$
    SELECT (due + time '23:59:59') AT TIME ZONE 'America/Sao_Paulo';
$$;

-- Instante local (Brasília) de uma data + hora, usado nos lembretes (RN09).
CREATE OR REPLACE FUNCTION ea_at(d date, t time) RETURNS timestamptz
LANGUAGE sql IMMUTABLE AS $$
    SELECT (d + t) AT TIME ZONE 'America/Sao_Paulo';
$$;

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

-- =============================================================================
-- 1. users — o Dono
-- =============================================================================
CREATE TABLE users (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name               text        NOT NULL CHECK (btrim(name) <> ''),
    email              text        NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    password_hash      text        NOT NULL CHECK (password_hash <> ''),
    reminders_enabled  boolean     NOT NULL DEFAULT true,   -- RN09 / caso de borda "sem canal de lembretes"
    created_at         timestamptz NOT NULL DEFAULT now()
);

-- E-mail único sem diferenciar maiúsculas/minúsculas.
CREATE UNIQUE INDEX ux_users_email ON users (lower(email));

-- =============================================================================
-- 2. contacts — entidade Amigo (tomador)
-- =============================================================================
CREATE TABLE contacts (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id        bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name           text        NOT NULL CHECK (btrim(name) <> ''),
    -- Dados normalizados pela API: telefone e CPF só com dígitos, e-mail em minúsculas.
    phone          text                                   -- obrigatório enquanto não anonimizado
        CONSTRAINT ck_contacts_phone_digits CHECK (phone IS NULL OR phone ~ '^[0-9]{10,11}$'),
    email          text        CHECK (email IS NULL OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    cpf            text                                   -- opcional
        CONSTRAINT ck_contacts_cpf CHECK (cpf IS NULL OR ea_cpf_valido(cpf)),
    archived       boolean     NOT NULL DEFAULT false,    -- RN03
    anonymized_at  timestamptz,                           -- RN04 (LGPD)
    created_at     timestamptz NOT NULL DEFAULT now(),

    -- RN04: contato ativo exige telefone; contato anonimizado não guarda dado pessoal
    -- e fica rotulado como "Contato Removido".
    CONSTRAINT ck_contacts_lgpd CHECK (
        (anonymized_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> '')
        OR
        (anonymized_at IS NOT NULL AND name = 'Contato Removido'
             AND phone IS NULL AND email IS NULL AND cpf IS NULL)
    ),

    -- Permite FKs compostas/validações de posse (mesmo Dono).
    CONSTRAINT ux_contacts_id_user UNIQUE (id, user_id)
);

CREATE INDEX ix_contacts_user_id       ON contacts (user_id);

-- Sem duplicidade por Dono (inclusive amigos arquivados). NULL não conflita,
-- então contatos anonimizados (LGPD) liberam telefone/e-mail/CPF.
CREATE UNIQUE INDEX ux_contacts_user_phone ON contacts (user_id, phone);
CREATE UNIQUE INDEX ux_contacts_user_email ON contacts (user_id, lower(email));
CREATE UNIQUE INDEX ux_contacts_user_cpf   ON contacts (user_id, cpf);
CREATE INDEX ix_contacts_user_selectable
    ON contacts (user_id, name) WHERE archived = false AND anonymized_at IS NULL;

-- =============================================================================
-- 3. items — entidade Objeto
-- =============================================================================
CREATE TABLE items (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id             bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code                text        NOT NULL CHECK (code ~ '^[0-9]{4,}$'),  -- '0001', gerado por trigger
    name                text        NOT NULL CHECK (btrim(name) <> ''),
    category            text        NOT NULL
        CHECK (category IN ('Ferramentas', 'Livros', 'Eletrônicos', 'Jogos', 'Outros')),
    -- RN02: um conjunto (ex.: "Coleção Harry Potter 7 Livros") é UMA unidade de cadastro.
    -- A marcação habilita a Devolução Parcial (RN15); as partes nunca viram registros.
    is_set              boolean     NOT NULL DEFAULT false,
    set_size            integer     CHECK (set_size IS NULL OR set_size >= 2),
    description         text,
    -- URL externa ou foto enviada pelo upload (/uploads/items/<uuid>.<ext>).
    photo_url           text
        CONSTRAINT ck_items_photo_url CHECK (
            photo_url IS NULL
            OR photo_url ~* '^https?://'
            OR photo_url ~ '^/uploads/items/[0-9a-f]{32}\.(jpg|png|webp)$'
        ),
    conservation_state  text        NOT NULL DEFAULT 'Bom'
        CHECK (conservation_state IN ('Novo', 'Bom', 'Desgastado', 'Danificado', 'Inutilizado')),
    status              text        NOT NULL DEFAULT 'Disponível'
        CHECK (status IN ('Disponível', 'Emprestado', 'Perdido', 'Arquivado')),
    last_damage_alert   text,                               -- RN14: alerta não bloqueante de Dano Leve
    created_at          timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT ux_items_user_code UNIQUE (user_id, code),
    CONSTRAINT ux_items_id_user   UNIQUE (id, user_id),
    -- RN02: quantidade de peças só faz sentido para conjuntos.
    CONSTRAINT ck_items_set_size  CHECK (is_set OR set_size IS NULL)
);

CREATE INDEX ix_items_user_id     ON items (user_id);
CREATE INDEX ix_items_user_status ON items (user_id, status);
CREATE INDEX ix_items_category    ON items (user_id, category);

-- Fotos enviadas pelo upload. Os bytes ficam no banco, não no disco do servidor
-- da API: em hospedagens como o Render o disco é apagado a cada deploy/reinício.
-- items.photo_url guarda '/uploads/items/<name>'; a API serve a foto nesse caminho.
-- Excluir o objeto apaga a foto (CASCADE).
CREATE TABLE item_photos (
    name          text        PRIMARY KEY CHECK (name ~ '^[0-9a-f]{32}\.(jpg|png|webp)$'),
    item_id       bigint      NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    content_type  text        NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    data          bytea       NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 20971520),  -- até 20 MB
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_item_photos_item_id ON item_photos (item_id);

-- =============================================================================
-- 4. loans — entidade Empréstimo
-- =============================================================================
CREATE TABLE loans (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id           bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item_id           bigint      NOT NULL,
    contact_id        bigint      NOT NULL,
    description       text,
    loan_date         date        NOT NULL DEFAULT ea_today(),  -- data de saída
    due_date          date        NOT NULL,                     -- prazo vigente (vence 23:59:59 BRT, RN06)
    return_date       date,                                     -- devolução total
    return_condition  text
        CHECK (return_condition IN ('Sem Alteração', 'Dano Leve', 'Dano Grave', 'Inutilizado')),
    status            text        NOT NULL DEFAULT 'Ativo'
        CHECK (status IN ('Ativo', 'Atrasado', 'Encerrado', 'Perdido')),
    renewals_count    integer     NOT NULL DEFAULT 0
        CHECK (renewals_count >= 0 AND renewals_count <= 3),     -- RN11
    lost_date         date,                                     -- data da declaração de perda (RN16)
    created_at        timestamptz NOT NULL DEFAULT now(),

    -- RN03: objeto/amigo com histórico não pode ser excluído (RESTRICT).
    -- As FKs compostas também garantem que objeto e amigo pertencem ao mesmo
    -- Dono do empréstimo. Excluir o Dono continua removendo tudo em cascata.
    CONSTRAINT fk_loans_item    FOREIGN KEY (item_id, user_id)
        REFERENCES items (id, user_id)    ON DELETE RESTRICT,
    CONSTRAINT fk_loans_contact FOREIGN KEY (contact_id, user_id)
        REFERENCES contacts (id, user_id) ON DELETE RESTRICT,

    -- RN07: prazo mínimo 1 dia, máximo acumulado de 365 dias desde a saída.
    CONSTRAINT ck_loans_due_window CHECK (
        due_date >= loan_date + 1 AND due_date <= loan_date + 365
    ),
    -- RN13: devolução total exige data e estado de devolução; nas demais situações
    -- esses campos ficam vazios (perda não tem devolução).
    CONSTRAINT ck_loans_return CHECK (
        (status = 'Encerrado' AND return_date IS NOT NULL AND return_condition IS NOT NULL)
        OR
        (status <> 'Encerrado' AND return_date IS NULL AND return_condition IS NULL)
    ),
    CONSTRAINT ck_loans_return_after_loan CHECK (return_date IS NULL OR return_date >= loan_date),
    -- RN16: a data da perda existe somente (e sempre) em empréstimos Perdidos.
    CONSTRAINT ck_loans_lost_date CHECK (
        (status = 'Perdido') = (lost_date IS NOT NULL) AND (lost_date IS NULL OR lost_date >= loan_date)
    ),

    CONSTRAINT ux_loans_id_user UNIQUE (id, user_id)
);

-- RN01: no máximo 1 empréstimo Ativo/Atrasado por objeto.
CREATE UNIQUE INDEX ux_loans_one_open_per_item
    ON loans (item_id) WHERE status IN ('Ativo', 'Atrasado');

CREATE INDEX ix_loans_user_id     ON loans (user_id);
CREATE INDEX ix_loans_user_status ON loans (user_id, status, due_date);
CREATE INDEX ix_loans_due_open    ON loans (due_date) WHERE status IN ('Ativo', 'Atrasado');
CREATE INDEX ix_loans_item_id     ON loans (item_id);
CREATE INDEX ix_loans_contact_id  ON loans (contact_id);

-- =============================================================================
-- 5. loan_renewals — entidade Renovação
-- =============================================================================
CREATE TABLE loan_renewals (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    loan_id       bigint      NOT NULL REFERENCES loans (id) ON DELETE CASCADE,
    user_id       bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    days_added    integer     NOT NULL CHECK (days_added >= 1),
    previous_due_date date    NOT NULL,   -- preenchido por trigger: rastreabilidade do prazo anterior
    new_due_date  date        NOT NULL,   -- RN12: MAX(prazo atual, data da renovação + dias); trigger calcula
    renewed_at    timestamptz NOT NULL DEFAULT now(),

    -- RN12: renovação só é registrada se ampliar o prazo.
    CONSTRAINT ck_renewals_extends CHECK (new_due_date > previous_due_date),
    -- RN10: apenas o Dono do empréstimo renova.
    CONSTRAINT fk_renewals_loan_owner FOREIGN KEY (loan_id, user_id)
        REFERENCES loans (id, user_id) ON DELETE CASCADE
);

CREATE INDEX ix_loan_renewals_loan_id ON loan_renewals (loan_id);
CREATE INDEX ix_loan_renewals_user_id ON loan_renewals (user_id);

-- =============================================================================
-- 6. history_adjustments — entidade Ajuste de Histórico (RN15, RN17)
-- =============================================================================
CREATE TABLE history_adjustments (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id             bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item_id             bigint      NOT NULL REFERENCES items (id) ON DELETE RESTRICT,   -- RN03
    loan_id             bigint      REFERENCES loans (id) ON DELETE SET NULL,
    adjustment_type     text        NOT NULL
        CHECK (adjustment_type IN ('Devolução Parcial', 'Recuperação')),
    description         text,
    -- RN17: estado de conservação informado na recuperação (aplicado ao objeto).
    recovered_conservation_state text
        CHECK (recovered_conservation_state IN ('Novo', 'Bom', 'Desgastado', 'Danificado', 'Inutilizado')),
    recorded_at         timestamptz NOT NULL DEFAULT now(),

    -- RN15: devolução parcial descreve obrigatoriamente o saldo pendente.
    CONSTRAINT ck_adj_partial_description CHECK (
        adjustment_type <> 'Devolução Parcial'
        OR (description IS NOT NULL AND btrim(description) <> '')
    ),
    -- Estado de conservação só se aplica a Recuperação, e é obrigatório nela.
    CONSTRAINT ck_adj_recovery_state CHECK (
        (adjustment_type = 'Recuperação'  AND recovered_conservation_state IS NOT NULL)
        OR
        (adjustment_type <> 'Recuperação' AND recovered_conservation_state IS NULL)
    )
);

CREATE INDEX ix_history_adj_user_id ON history_adjustments (user_id);
CREATE INDEX ix_history_adj_item_id ON history_adjustments (item_id, recorded_at);
CREATE INDEX ix_history_adj_loan_id ON history_adjustments (loan_id);

-- =============================================================================
-- 7. reminders — Lembretes de prazo (RN09)
-- =============================================================================
CREATE TABLE reminders (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id        bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    loan_id        bigint      NOT NULL REFERENCES loans (id) ON DELETE CASCADE,
    reminder_type  text        NOT NULL CHECK (reminder_type IN ('Prevencao', 'Vencimento', 'Atraso')),
    scheduled_for  timestamptz NOT NULL,
    status         text        NOT NULL DEFAULT 'Pendente'
        CHECK (status IN ('Pendente', 'Enviado', 'Cancelado')),
    created_at     timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT fk_reminders_loan_owner FOREIGN KEY (loan_id, user_id)
        REFERENCES loans (id, user_id) ON DELETE CASCADE
);

-- Evita lembrete pendente duplicado para o mesmo disparo.
CREATE UNIQUE INDEX ux_reminders_pending_slot
    ON reminders (loan_id, reminder_type, scheduled_for) WHERE status = 'Pendente';
CREATE INDEX ix_reminders_user_id     ON reminders (user_id);
CREATE INDEX ix_reminders_loan_id     ON reminders (loan_id);
CREATE INDEX ix_reminders_due_pending ON reminders (scheduled_for) WHERE status = 'Pendente';
CREATE INDEX ix_reminders_status      ON reminders (status);

-- =============================================================================
-- TRIGGERS DE INTEGRIDADE E REGRAS DE NEGÓCIO
-- =============================================================================

-- -----------------------------------------------------------------------------
-- items: código sequencial por Dono ('0001', '0002', ...)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_items_assign_code() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.code IS NULL THEN
        -- Serializa a geração por Dono para evitar códigos repetidos em concorrência.
        PERFORM pg_advisory_xact_lock(hashtext('items.code'), NEW.user_id::int);
        SELECT lpad((COALESCE(MAX(code::bigint), 0) + 1)::text, 4, '0')
          INTO NEW.code
          FROM items
         WHERE user_id = NEW.user_id;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER items_assign_code
    BEFORE INSERT ON items
    FOR EACH ROW EXECUTE FUNCTION trg_items_assign_code();

-- -----------------------------------------------------------------------------
-- items: RN03 — não arquivar objeto com empréstimo em andamento; e a situação
-- "Emprestado" só existe enquanto houver empréstimo Ativo/Atrasado.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_items_guard_status() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    has_open_loan boolean;
BEGIN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NEW;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM loans
         WHERE item_id = NEW.id AND status IN ('Ativo', 'Atrasado')
    ) INTO has_open_loan;

    IF has_open_loan AND NEW.status <> 'Emprestado' THEN
        RAISE EXCEPTION 'Objeto % possui empréstimo em andamento e não pode passar para "%".',
            NEW.code, NEW.status
            USING ERRCODE = 'check_violation', HINT = 'RN03';
    END IF;

    IF NEW.status = 'Emprestado' AND NOT has_open_loan THEN
        RAISE EXCEPTION 'Objeto % só pode ficar "Emprestado" com um empréstimo Ativo/Atrasado.', NEW.code
            USING ERRCODE = 'check_violation', HINT = 'RN01';
    END IF;

    -- RN17: um objeto Perdido só volta a circular via ajuste de Recuperação
    -- (o trigger de ajuste marca a flag de sessão abaixo).
    IF OLD.status = 'Perdido'
       AND COALESCE(current_setting('emprestaai.recovering', true), '') <> 'on' THEN
        RAISE EXCEPTION 'Objeto % está Perdido; registre um ajuste de "Recuperação".', NEW.code
            USING ERRCODE = 'check_violation', HINT = 'RN17';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER items_guard_status
    BEFORE UPDATE OF status ON items
    FOR EACH ROW EXECUTE FUNCTION trg_items_guard_status();

-- -----------------------------------------------------------------------------
-- contacts: RN03 — não arquivar amigo com empréstimo em andamento.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_contacts_guard_archive() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.archived AND NOT OLD.archived AND OLD.anonymized_at IS NULL
       AND NEW.anonymized_at IS NULL
       AND EXISTS (SELECT 1 FROM loans
                    WHERE contact_id = NEW.id AND status IN ('Ativo', 'Atrasado')) THEN
        RAISE EXCEPTION 'Amigo possui empréstimos em andamento e não pode ser arquivado.'
            USING ERRCODE = 'check_violation', HINT = 'RN03';
    END IF;

    IF OLD.anonymized_at IS NOT NULL AND NEW.anonymized_at IS NULL THEN
        RAISE EXCEPTION 'A anonimização (LGPD) é irreversível.'
            USING ERRCODE = 'check_violation', HINT = 'RN04';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER contacts_guard_archive
    BEFORE UPDATE ON contacts
    FOR EACH ROW EXECUTE FUNCTION trg_contacts_guard_archive();

-- RN04: anonimização sob demanda — apaga dados pessoais e preserva o histórico.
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

-- -----------------------------------------------------------------------------
-- reminders: (re)agendamento conforme RN09
--   Prevenção : véspera do prazo, 09:00
--   Vencimento: dia do prazo, 09:00
--   Atraso    : do 1º ao 7º dia de atraso, 10:00 (a partir do 8º dia cessam)
-- Só agenda disparos futuros; pendentes anteriores são cancelados.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION schedule_loan_reminders(p_loan_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    l loans%ROWTYPE;
BEGIN
    SELECT * INTO l FROM loans WHERE id = p_loan_id;

    UPDATE reminders SET status = 'Cancelado'
     WHERE loan_id = p_loan_id AND status = 'Pendente';

    IF l.status NOT IN ('Ativo', 'Atrasado') THEN
        RETURN;
    END IF;

    INSERT INTO reminders (user_id, loan_id, reminder_type, scheduled_for)
    SELECT l.user_id, l.id, s.reminder_type, s.scheduled_for
      FROM (
            SELECT 'Prevencao'::text AS reminder_type, ea_at(l.due_date - 1, time '09:00') AS scheduled_for
            UNION ALL
            SELECT 'Vencimento', ea_at(l.due_date, time '09:00')
            UNION ALL
            SELECT 'Atraso', ea_at(l.due_date + d, time '10:00')
              FROM generate_series(1, 7) AS d
           ) s
     WHERE s.scheduled_for > now();
END;
$$;

-- -----------------------------------------------------------------------------
-- loans: validações de criação (RN01, RN03, RN04, mesmo Dono)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_loans_before_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    it items%ROWTYPE;
    ct contacts%ROWTYPE;
BEGIN
    IF NEW.status NOT IN ('Ativo', 'Atrasado') THEN
        RAISE EXCEPTION 'Um empréstimo nasce Ativo; encerramento/perda são transições posteriores.'
            USING ERRCODE = 'check_violation';
    END IF;

    SELECT * INTO it FROM items    WHERE id = NEW.item_id    FOR UPDATE;
    SELECT * INTO ct FROM contacts WHERE id = NEW.contact_id;

    -- RN01: só objetos Disponíveis e não Inutilizados.
    IF it.status <> 'Disponível' THEN
        RAISE EXCEPTION 'Objeto % está "%"; apenas objetos Disponíveis podem ser emprestados.',
            it.code, it.status USING ERRCODE = 'check_violation', HINT = 'RN01';
    END IF;
    IF it.conservation_state = 'Inutilizado' THEN
        RAISE EXCEPTION 'Objeto % está Inutilizado e não pode ser emprestado.', it.code
            USING ERRCODE = 'check_violation', HINT = 'RN01/RN14';
    END IF;

    -- RN03/RN04: amigo arquivado ou anonimizado não pode ser escolhido.
    IF ct.archived OR ct.anonymized_at IS NOT NULL THEN
        RAISE EXCEPTION 'O amigo escolhido está arquivado ou removido.'
            USING ERRCODE = 'check_violation', HINT = 'RN03/RN04';
    END IF;

    NEW.renewals_count := 0;
    RETURN NEW;
END;
$$;

CREATE TRIGGER loans_before_insert
    BEFORE INSERT ON loans
    FOR EACH ROW EXECUTE FUNCTION trg_loans_before_insert();

-- -----------------------------------------------------------------------------
-- loans: máquina de estados e imutabilidade (seção 7.1 da especificação)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_loans_before_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- Encerrado e Perdido são situações finais: o registro não pode mais mudar.
    IF OLD.status IN ('Encerrado', 'Perdido') THEN
        RAISE EXCEPTION 'Empréstimo % está "%" e não pode ser alterado.', OLD.id, OLD.status
            USING ERRCODE = 'check_violation', HINT = 'RN17';
    END IF;

    IF NEW.item_id    <> OLD.item_id
       OR NEW.contact_id <> OLD.contact_id
       OR NEW.user_id    <> OLD.user_id
       OR NEW.loan_date  <> OLD.loan_date THEN
        RAISE EXCEPTION 'Objeto, amigo, Dono e data de saída de um empréstimo são imutáveis.'
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.renewals_count < OLD.renewals_count THEN
        RAISE EXCEPTION 'O contador de renovações não pode diminuir.'
            USING ERRCODE = 'check_violation', HINT = 'RN11';
    END IF;

    -- RN12: o prazo vigente nunca é encurtado.
    IF NEW.due_date < OLD.due_date THEN
        RAISE EXCEPTION 'O prazo de devolução não pode ser encurtado.'
            USING ERRCODE = 'check_violation', HINT = 'RN12';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER loans_before_update
    BEFORE UPDATE ON loans
    FOR EACH ROW EXECUTE FUNCTION trg_loans_before_update();

-- -----------------------------------------------------------------------------
-- loans: efeitos no objeto e nos lembretes (RN01, RN09, RN14, RN16)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_loans_after_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE items SET status = 'Emprestado' WHERE id = NEW.item_id;
        PERFORM schedule_loan_reminders(NEW.id);
        RETURN NULL;
    END IF;

    -- Devolução total → RN14
    IF NEW.status = 'Encerrado' AND OLD.status <> 'Encerrado' THEN
        UPDATE items
           SET status = 'Disponível',
               conservation_state = CASE NEW.return_condition
                                        WHEN 'Dano Grave'  THEN 'Danificado'
                                        WHEN 'Inutilizado' THEN 'Inutilizado'
                                        ELSE conservation_state
                                    END,
               last_damage_alert  = CASE NEW.return_condition
                                        WHEN 'Dano Leve' THEN format(
                                            'Dano leve registrado na devolução de %s (empréstimo #%s).',
                                            to_char(NEW.return_date, 'DD/MM/YYYY'), NEW.id)
                                        ELSE last_damage_alert
                                    END
         WHERE id = NEW.item_id;
    -- Declaração de perda → RN16 (inclui saldo pendente de conjunto, RN15)
    ELSIF NEW.status = 'Perdido' AND OLD.status <> 'Perdido' THEN
        UPDATE items SET status = 'Perdido' WHERE id = NEW.item_id;
    END IF;

    -- RN09: cancela ao encerrar/perder; reprograma quando o prazo muda.
    IF NEW.status IN ('Encerrado', 'Perdido') OR NEW.due_date <> OLD.due_date THEN
        PERFORM schedule_loan_reminders(NEW.id);
    END IF;

    RETURN NULL;
END;
$$;

CREATE TRIGGER loans_after_write
    AFTER INSERT OR UPDATE ON loans
    FOR EACH ROW EXECUTE FUNCTION trg_loans_after_write();

-- RN08: virada do dia — empréstimos Ativos com prazo vencido passam a Atrasado.
-- Deve ser executada por um job diário logo após 00:00 (America/Sao_Paulo).
CREATE OR REPLACE FUNCTION refresh_overdue_loans() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
    n integer;
BEGIN
    UPDATE loans SET status = 'Atrasado'
     WHERE status = 'Ativo' AND due_date < ea_today();
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END;
$$;

-- -----------------------------------------------------------------------------
-- loan_renewals: RN07, RN10, RN11, RN12
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_renewals_before_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    l loans%ROWTYPE;
    computed date;
BEGIN
    SELECT * INTO l FROM loans WHERE id = NEW.loan_id FOR UPDATE;

    IF l.status NOT IN ('Ativo', 'Atrasado') THEN
        RAISE EXCEPTION 'Só empréstimos Ativos ou Atrasados podem ser renovados.'
            USING ERRCODE = 'check_violation', HINT = 'RN12';
    END IF;

    IF l.renewals_count >= 3 THEN
        RAISE EXCEPTION 'Limite de 3 renovações atingido para o empréstimo %.', l.id
            USING ERRCODE = 'check_violation', HINT = 'RN11';
    END IF;

    -- RN12: nova data = MAX(prazo atual, data da renovação + dias adicionados)
    computed := GREATEST(l.due_date, ea_local_date(NEW.renewed_at) + NEW.days_added);

    IF computed = l.due_date THEN
        RAISE EXCEPTION 'A renovação não amplia o prazo vigente (%); nada foi registrado.',
            to_char(l.due_date, 'DD/MM/YYYY')
            USING ERRCODE = 'check_violation', HINT = 'RN12';
    END IF;

    -- RN07: prazo acumulado máximo de 365 dias desde a saída.
    IF computed > l.loan_date + 365 THEN
        RAISE EXCEPTION 'Renovação bloqueada: o prazo máximo permitido é %.',
            to_char(l.loan_date + 365, 'DD/MM/YYYY')
            USING ERRCODE = 'check_violation', HINT = 'RN07';
    END IF;

    NEW.user_id           := l.user_id;        -- RN10: sempre o Dono do empréstimo
    NEW.previous_due_date := l.due_date;
    NEW.new_due_date      := computed;
    RETURN NEW;
END;
$$;

CREATE TRIGGER renewals_before_insert
    BEFORE INSERT ON loan_renewals
    FOR EACH ROW EXECUTE FUNCTION trg_renewals_before_insert();

CREATE OR REPLACE FUNCTION trg_renewals_after_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE loans
       SET due_date       = NEW.new_due_date,
           renewals_count = renewals_count + 1,
           -- Atrasado renovado volta a Ativo se o novo prazo ainda não venceu.
           status         = CASE WHEN NEW.new_due_date >= ea_today() THEN 'Ativo' ELSE 'Atrasado' END
     WHERE id = NEW.loan_id;
    RETURN NULL;
END;
$$;

CREATE TRIGGER renewals_after_insert
    AFTER INSERT ON loan_renewals
    FOR EACH ROW EXECUTE FUNCTION trg_renewals_after_insert();

-- Renovações são histórico: não se editam.
CREATE OR REPLACE FUNCTION trg_block_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Registros de % são históricos e não podem ser alterados.', TG_TABLE_NAME
        USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER renewals_block_update
    BEFORE UPDATE ON loan_renewals
    FOR EACH ROW EXECUTE FUNCTION trg_block_update();

-- -----------------------------------------------------------------------------
-- history_adjustments: RN15 (Devolução Parcial) e RN17 (Recuperação)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_adjustments_before_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    it items%ROWTYPE;
    l  loans%ROWTYPE;
BEGIN
    SELECT * INTO it FROM items WHERE id = NEW.item_id FOR UPDATE;

    IF it.user_id <> NEW.user_id THEN
        RAISE EXCEPTION 'O objeto não pertence a este Dono.' USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.loan_id IS NOT NULL THEN
        SELECT * INTO l FROM loans WHERE id = NEW.loan_id;
        IF l.item_id <> NEW.item_id THEN
            RAISE EXCEPTION 'O empréstimo % não se refere ao objeto %.', l.id, it.code
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    IF NEW.adjustment_type = 'Devolução Parcial' THEN
        IF NOT it.is_set THEN
            RAISE EXCEPTION 'Devolução parcial só se aplica a objetos do tipo conjunto.'
                USING ERRCODE = 'check_violation', HINT = 'RN02/RN15';
        END IF;
        IF NEW.loan_id IS NULL OR l.status NOT IN ('Ativo', 'Atrasado') THEN
            RAISE EXCEPTION 'Devolução parcial exige um empréstimo Ativo ou Atrasado.'
                USING ERRCODE = 'check_violation', HINT = 'RN15';
        END IF;

    ELSIF NEW.adjustment_type = 'Recuperação' THEN
        IF it.status <> 'Perdido' THEN
            RAISE EXCEPTION 'Só objetos Perdidos podem ser recuperados (situação atual: %).', it.status
                USING ERRCODE = 'check_violation', HINT = 'RN17';
        END IF;
        -- Vincula ao empréstimo que originou a perda, se não informado.
        IF NEW.loan_id IS NULL THEN
            SELECT id INTO NEW.loan_id FROM loans
             WHERE item_id = NEW.item_id AND status = 'Perdido'
             ORDER BY loan_date DESC, id DESC LIMIT 1;
        END IF;
        IF NEW.loan_id IS NULL THEN
            RAISE EXCEPTION 'Recuperação exige o empréstimo em que o objeto foi perdido.'
                USING ERRCODE = 'check_violation', HINT = 'RN17';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER adjustments_before_insert
    BEFORE INSERT ON history_adjustments
    FOR EACH ROW EXECUTE FUNCTION trg_adjustments_before_insert();

CREATE OR REPLACE FUNCTION trg_adjustments_after_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- RN17: objeto volta a Disponível com o estado informado;
    -- o empréstimo original permanece Perdido (não é tocado).
    IF NEW.adjustment_type = 'Recuperação' THEN
        PERFORM set_config('emprestaai.recovering', 'on', true);
        UPDATE items
           SET status = 'Disponível',
               conservation_state = NEW.recovered_conservation_state
         WHERE id = NEW.item_id;
        PERFORM set_config('emprestaai.recovering', 'off', true);
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER adjustments_after_insert
    AFTER INSERT ON history_adjustments
    FOR EACH ROW EXECUTE FUNCTION trg_adjustments_after_insert();

-- Ajustes são histórico imutável. (A FK ON DELETE SET NULL de loan_id continua
-- funcionando, pois só atinge a coluna loan_id.)
CREATE OR REPLACE FUNCTION trg_adjustments_block_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.loan_id IS NULL AND OLD.loan_id IS NOT NULL
       AND (NEW.item_id, NEW.adjustment_type, NEW.description, NEW.recorded_at)
           IS NOT DISTINCT FROM (OLD.item_id, OLD.adjustment_type, OLD.description, OLD.recorded_at) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Ajustes de histórico não podem ser alterados.' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER adjustments_block_update
    BEFORE UPDATE ON history_adjustments
    FOR EACH ROW EXECUTE FUNCTION trg_adjustments_block_update();

-- =============================================================================
-- VIEW de consulta: listagem de empréstimos com indicadores calculados
-- (RN06 vencimento, RN08 atraso, RN16 sugestão de perda, RN14 alerta de dano)
-- =============================================================================
CREATE VIEW v_loans AS
SELECT
    l.id,
    l.user_id,
    l.item_id,
    i.code                                   AS item_code,
    i.name                                   AS item_name,
    i.category                               AS item_category,
    i.is_set                                 AS item_is_set,
    i.last_damage_alert                      AS item_damage_alert,
    l.contact_id,
    c.name                                   AS contact_name,   -- "Contato Removido" após RN04
    l.description,
    l.loan_date,
    l.due_date,
    ea_deadline(l.due_date)                  AS due_at,         -- 23:59:59 BRT (RN06)
    l.return_date,
    l.return_condition,
    l.renewals_count,
    3 - l.renewals_count                     AS renewals_left,
    l.loan_date + 365                        AS max_due_date,   -- RN07
    -- Situação efetiva, mesmo antes do job diário (RN08).
    CASE WHEN l.status = 'Ativo' AND ea_today() > l.due_date THEN 'Atrasado'
         ELSE l.status END                   AS effective_status,
    CASE WHEN l.status IN ('Ativo', 'Atrasado') AND ea_today() > l.due_date
         THEN ea_today() - l.due_date ELSE 0 END AS days_overdue,
    -- RN16: sugestão a partir do 31º dia de atraso (somente alerta).
    (l.status IN ('Ativo', 'Atrasado') AND ea_today() - l.due_date > 30) AS suggest_mark_lost,
    EXISTS (SELECT 1 FROM history_adjustments h
             WHERE h.loan_id = l.id AND h.adjustment_type = 'Devolução Parcial') AS has_partial_return,
    l.status,
    l.created_at
FROM loans l
JOIN items    i ON i.id = l.item_id
JOIN contacts c ON c.id = l.contact_id;

COMMIT;
