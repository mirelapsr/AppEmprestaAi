-- =============================================================================
-- Empresta Aí — Dados de exemplo (executar após schema.sql)
-- -----------------------------------------------------------------------------
-- Todas as datas são relativas a "hoje" em America/Sao_Paulo (ea_today()),
-- então os cenários de atraso, sugestão de perda e lembretes continuam válidos
-- em qualquer dia em que o seed for executado.
--
-- Os dados são inseridos pelo mesmo caminho que a aplicação usaria
-- (cria empréstimo → renova → encerra/perde → ajusta), de modo que os triggers
-- do schema validam e aplicam as regras RN01–RN17 também aqui.
--
-- Login de teste:  dono@example.com  /  senha: emprestaai123
-- (hash bcrypt de exemplo — troque em qualquer ambiente real)
-- =============================================================================

SET client_encoding = 'UTF8';

BEGIN;

-- Idempotência: remove o Dono de teste e todos os seus dados (ON DELETE CASCADE).
DELETE FROM users WHERE lower(email) = 'dono@example.com';

DO $$
DECLARE
    t        date := ea_today();
    v_user   bigint;

    -- Amigos
    c_carlos bigint;
    c_ana    bigint;
    c_joao   bigint;
    c_marina bigint;
    c_pedro  bigint;

    -- Objetos
    i_furadeira bigint;
    i_cleancode bigint;
    i_hp        bigint;
    i_catan     bigint;
    i_notebook  bigint;
    i_martelo   bigint;
    i_serra     bigint;
    i_xadrez    bigint;
    i_patins    bigint;

    -- Empréstimos
    l_furadeira bigint;
    l_cleancode bigint;
    l_hp        bigint;
    l_catan     bigint;
    l_notebook  bigint;
    l_martelo   bigint;
    l_serra     bigint;
    l_xadrez    bigint;
BEGIN
    ---------------------------------------------------------------------------
    -- 1. Dono
    ---------------------------------------------------------------------------
    INSERT INTO users (name, email, password_hash, reminders_enabled)
    VALUES ('Mirela Rodrigues (Teste)', 'dono@example.com',
            '$2b$12$V5le8SGvd/I6wL5eFODsD.iYVsphwbXuS/ALBxWrSm.zaedMBTIlO', true)
    RETURNING id INTO v_user;

    ---------------------------------------------------------------------------
    -- 2. Amigos (contacts)
    ---------------------------------------------------------------------------
    INSERT INTO contacts (user_id, name, phone, email)
    VALUES (v_user, 'Carlos Silva', '11987654321', 'carlos.silva@example.com')
    RETURNING id INTO c_carlos;

    INSERT INTO contacts (user_id, name, phone, email)
    VALUES (v_user, 'Ana Souza', '21998765432', 'ana.souza@example.com')
    RETURNING id INTO c_ana;

    INSERT INTO contacts (user_id, name, phone)
    VALUES (v_user, 'João Pereira', '31976543210')
    RETURNING id INTO c_joao;

    -- RN03: amigo arquivado (sem empréstimos em andamento) — não aparece para novos empréstimos.
    INSERT INTO contacts (user_id, name, phone, email, archived)
    VALUES (v_user, 'Marina Costa', '41965432109', 'marina.costa@example.com', true)
    RETURNING id INTO c_marina;

    -- RN04: este amigo terá histórico e depois será anonimizado (LGPD).
    INSERT INTO contacts (user_id, name, phone, email)
    VALUES (v_user, 'Pedro Almeida', '51954321098', 'pedro.almeida@example.com')
    RETURNING id INTO c_pedro;

    ---------------------------------------------------------------------------
    -- 3. Objetos (items) — código '0001', '0002'... gerado pelo trigger
    ---------------------------------------------------------------------------
    INSERT INTO items (user_id, name, category, description, conservation_state, photo_url)
    VALUES (v_user, 'Furadeira de Impacto 500W', 'Ferramentas',
            'Acompanha maleta e jogo de brocas.', 'Bom',
            'https://i.pinimg.com/736x/46/2e/fa/462efac9ca6c7c2ea48f520c995ae6ef.jpg')
    RETURNING id INTO i_furadeira;                                        -- 0001

    INSERT INTO items (user_id, name, category, description, conservation_state, photo_url)
    VALUES (v_user, 'Livro Clean Code', 'Livros',
            'Robert C. Martin, edição em português.', 'Bom',
            'https://tse2.mm.bing.net/th/id/OIP.NMKTx2Uv6WEy02UysYc_XwHaE8?r=0&w=600&h=400&rs=1&pid=ImgDetMain&o=7&rm=3')
    RETURNING id INTO i_cleancode;                                        -- 0002

    -- RN02: conjunto cadastrado como UMA unidade.
    INSERT INTO items (user_id, name, category, is_set, set_size, description, conservation_state, photo_url)
    VALUES (v_user, 'Coleção Harry Potter 7 Livros', 'Livros', true, 7,
            'Box com os 7 volumes (capa dura).', 'Bom',
            'https://i.pinimg.com/736x/47/84/6b/47846b2ba58431e59b07f2c91dfb114c.jpg')
    RETURNING id INTO i_hp;                                               -- 0003

    INSERT INTO items (user_id, name, category, description, conservation_state, photo_url)
    VALUES (v_user, 'Jogo Catan', 'Jogos', 'Jogo base, todas as peças conferidas.', 'Novo',
            'https://photos.enjoei.com.br/catan-jogo-de-tabuleiro/1200xN/czM6Ly9waG90b3MuZW5qb2VpLmNvbS5ici9wcm9kdWN0cy84MTQwMjUwL2VmOTQwOThlZWEwNmUxNTUxMjBjNTM3ZTU3Mzk5NDBiLmpwZw')
    RETURNING id INTO i_catan;                                            -- 0004

    INSERT INTO items (user_id, name, category, description, conservation_state, photo_url)
    VALUES (v_user, 'Notebook Velho', 'Eletrônicos', 'Notebook 14" com carregador.', 'Desgastado',
            'https://cdn.awsli.com.br/300x300/502/502130/produto/275956656/d_877154-mlb76880866616_062024-o-8hjr8ngpoo.jpg')
    RETURNING id INTO i_notebook;                                         -- 0005

    INSERT INTO items (user_id, name, category, conservation_state, photo_url)
    VALUES (v_user, 'Martelo', 'Ferramentas', 'Bom',
            'https://tse2.mm.bing.net/th/id/OIP.r_r8vV1rkPm7sL68QhkpxgHaE8?r=0&rs=1&pid=ImgDetMain&o=7&rm=3')
    RETURNING id INTO i_martelo;                                          -- 0006

    INSERT INTO items (user_id, name, category, description, conservation_state, photo_url)
    VALUES (v_user, 'Serra Tico-Tico', 'Ferramentas', 'Inclui 3 lâminas para madeira.', 'Bom',
            'https://tse4.mm.bing.net/th/id/OIP.uKLKuHiGbft1yYDrSNjQ9QHaHa?r=0&rs=1&pid=ImgDetMain&o=7&rm=3')
    RETURNING id INTO i_serra;                                            -- 0007

    INSERT INTO items (user_id, name, category, conservation_state, photo_url)
    VALUES (v_user, 'Jogo de Xadrez', 'Jogos', 'Novo',
            'https://i.pinimg.com/736x/9d/d9/f0/9dd9f0ff13aff54623593b5ba04247d2.jpg')
    RETURNING id INTO i_xadrez;                                           -- 0008

    -- RN03: objeto arquivado — permanece no inventário mas fora de novos empréstimos.
    INSERT INTO items (user_id, name, category, conservation_state, status)
    VALUES (v_user, 'Patins Antigos', 'Outros', 'Desgastado', 'Arquivado')
    RETURNING id INTO i_patins;                                           -- 0009

    ---------------------------------------------------------------------------
    -- 4. Empréstimos
    ---------------------------------------------------------------------------

    -- 4.1 ATRASADO há 38 dias → sugestão de "Declarar como Perdido" (RN16).
    --     Ferramentas: prazo padrão 7 dias (RN05).
    INSERT INTO loans (user_id, item_id, contact_id, description, loan_date, due_date)
    VALUES (v_user, i_furadeira, c_carlos, 'Reforma do banheiro.', t - 45, t - 38)
    RETURNING id INTO l_furadeira;

    -- 4.2 ATIVO com 1 renovação feita antes do vencimento (RN12):
    --     prazo t+10; renovação há 2 dias com +20 dias → MAX(t+10, t-2+20) = t+18.
    INSERT INTO loans (user_id, item_id, contact_id, loan_date, due_date)
    VALUES (v_user, i_cleancode, c_ana, t - 20, t + 10)
    RETURNING id INTO l_cleancode;

    INSERT INTO loan_renewals (loan_id, user_id, days_added, renewed_at)
    VALUES (l_cleancode, v_user, 20, now() - interval '2 days');

    -- 4.3 ATRASADO (10 dias) com DEVOLUÇÃO PARCIAL de conjunto (RN15):
    --     o empréstimo segue Atrasado e o objeto segue Emprestado.
    INSERT INTO loans (user_id, item_id, contact_id, description, loan_date, due_date)
    VALUES (v_user, i_hp, c_joao, 'Para maratona de leitura nas férias.', t - 40, t - 10)
    RETURNING id INTO l_hp;

    INSERT INTO history_adjustments (user_id, item_id, loan_id, adjustment_type, description, recorded_at)
    VALUES (v_user, i_hp, l_hp, 'Devolução Parcial',
            'Devolvidos os volumes 1 a 5. Saldo pendente: volumes 6 (Enigma do Príncipe) e 7 (Relíquias da Morte).',
            now() - interval '5 days');

    -- 4.4 ENCERRADO com "Dano Leve" (RN14): objeto volta Disponível,
    --     conservação inalterada e alerta não bloqueante gravado.
    INSERT INTO loans (user_id, item_id, contact_id, loan_date, due_date)
    VALUES (v_user, i_catan, c_ana, t - 90, t - 60)
    RETURNING id INTO l_catan;

    UPDATE loans
       SET status = 'Encerrado', return_date = t - 62, return_condition = 'Dano Leve'
     WHERE id = l_catan;

    -- 4.5 ENCERRADO com "Dano Grave" (RN14): conservação passa a Danificado.
    --     Tomador será anonimizado em seguida (RN04).
    INSERT INTO loans (user_id, item_id, contact_id, loan_date, due_date)
    VALUES (v_user, i_martelo, c_pedro, t - 120, t - 113)
    RETURNING id INTO l_martelo;

    UPDATE loans
       SET status = 'Encerrado', return_date = t - 112, return_condition = 'Dano Grave'
     WHERE id = l_martelo;

    -- 4.6 ENCERRADO "Sem Alteração", com uma renovação no histórico (RN11/RN12).
    INSERT INTO loans (user_id, item_id, contact_id, loan_date, due_date)
    VALUES (v_user, i_xadrez, c_carlos, t - 60, t - 30)
    RETURNING id INTO l_xadrez;

    INSERT INTO loan_renewals (loan_id, user_id, days_added, renewed_at)
    VALUES (l_xadrez, v_user, 10, now() - interval '32 days');   -- novo prazo: t-22

    UPDATE loans
       SET status = 'Encerrado', return_date = t - 25, return_condition = 'Sem Alteração'
     WHERE id = l_xadrez;

    -- 4.7 PERDIDO (declaração manual, RN16): objeto fica Perdido.
    INSERT INTO loans (user_id, item_id, contact_id, description, loan_date, due_date)
    VALUES (v_user, i_notebook, c_carlos, 'Usar no curso de Excel.', t - 200, t - 186)
    RETURNING id INTO l_notebook;

    UPDATE loans SET status = 'Perdido', lost_date = t - 170 WHERE id = l_notebook;

    -- 4.8 PERDIDO e depois RECUPERADO (RN17): o empréstimo continua Perdido;
    --     o objeto volta a Disponível com o estado de conservação informado.
    INSERT INTO loans (user_id, item_id, contact_id, loan_date, due_date)
    VALUES (v_user, i_serra, c_joao, t - 150, t - 143)
    RETURNING id INTO l_serra;

    UPDATE loans SET status = 'Perdido', lost_date = t - 100 WHERE id = l_serra;

    INSERT INTO history_adjustments (user_id, item_id, loan_id, adjustment_type, description,
                                     recovered_conservation_state, recorded_at)
    VALUES (v_user, i_serra, l_serra, 'Recuperação',
            'Encontrada na garagem do João; lâminas com desgaste.', 'Desgastado',
            now() - interval '30 days');

    ---------------------------------------------------------------------------
    -- 5. LGPD (RN04): anonimiza o Pedro, preservando o empréstimo do Martelo.
    ---------------------------------------------------------------------------
    PERFORM anonymize_contact(c_pedro);

    ---------------------------------------------------------------------------
    -- 6. RN08: virada do dia — marca como Atrasado o que já venceu.
    ---------------------------------------------------------------------------
    PERFORM refresh_overdue_loans();

    ---------------------------------------------------------------------------
    -- 7. Lembretes já disparados (histórico, RN09).
    --    Os lembretes futuros do Clean Code foram agendados pelos triggers.
    ---------------------------------------------------------------------------

    -- Furadeira (prazo t-38): prevenção, vencimento e os 7 de atraso enviados;
    -- a partir do 8º dia de atraso os lembretes cessam.
    INSERT INTO reminders (user_id, loan_id, reminder_type, scheduled_for, status)
    SELECT v_user, l_furadeira, x.reminder_type, x.scheduled_for, 'Enviado'
      FROM (
            SELECT 'Prevencao'::text AS reminder_type, ea_at(t - 39, time '09:00') AS scheduled_for
            UNION ALL SELECT 'Vencimento', ea_at(t - 38, time '09:00')
            UNION ALL SELECT 'Atraso', ea_at(t - 38 + d, time '10:00') FROM generate_series(1, 7) d
           ) x;

    -- Harry Potter (prazo t-10): todos os lembretes do ciclo já enviados.
    INSERT INTO reminders (user_id, loan_id, reminder_type, scheduled_for, status)
    SELECT v_user, l_hp, x.reminder_type, x.scheduled_for, 'Enviado'
      FROM (
            SELECT 'Prevencao'::text AS reminder_type, ea_at(t - 11, time '09:00') AS scheduled_for
            UNION ALL SELECT 'Vencimento', ea_at(t - 10, time '09:00')
            UNION ALL SELECT 'Atraso', ea_at(t - 10 + d, time '10:00') FROM generate_series(1, 7) d
           ) x;

    -- Clean Code: nada a inserir — os lembretes do prazo original (t+10) foram
    -- cancelados e reprogramados para t+18 pelo trigger da renovação (RN09).

    -- Notebook: lembretes pendentes cancelados ao declarar a perda.
    INSERT INTO reminders (user_id, loan_id, reminder_type, scheduled_for, status)
    VALUES (v_user, l_notebook, 'Vencimento', ea_at(t - 186, time '09:00'), 'Enviado'),
           (v_user, l_notebook, 'Atraso',     ea_at(t - 185, time '10:00'), 'Enviado'),
           (v_user, l_notebook, 'Atraso',     ea_at(t - 184, time '10:00'), 'Cancelado');
END;
$$;

COMMIT;

-- -----------------------------------------------------------------------------
-- Conferência rápida (opcional)
-- -----------------------------------------------------------------------------
-- SELECT code, name, category, conservation_state, status, last_damage_alert FROM items ORDER BY code;
-- SELECT id, item_name, contact_name, loan_date, due_date, effective_status,
--        days_overdue, suggest_mark_lost, renewals_count, has_partial_return
--   FROM v_loans ORDER BY id;
-- SELECT loan_id, reminder_type, scheduled_for, status FROM reminders ORDER BY loan_id, scheduled_for;
