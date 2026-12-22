import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import ClippedPhoto from "../components/ClippedPhoto.jsx";
import Icon from "../components/Icon.jsx";
import Modal, { ConfirmModal, FormError, ModalFooter, useConfirmStep } from "../components/Modal.jsx";
import PageHeader from "../components/PageHeader.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import { ListState, SearchField, SegmentedFilter } from "../components/Toolbar.jsx";
import { useReminders } from "../contexts/RemindersContext.jsx";
import { useSimulation } from "../contexts/SimulationContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { addDays, formatDate } from "../lib/dates.js";
import {
  DEFAULT_LOAN_DAYS,
  MAX_LOAN_DAYS,
  MAX_RENEWALS,
  MIN_LOAN_DAYS,
  OPEN_LOAN_STATUSES,
  RETURN_CONDITIONS,
  errorText,
  plural,
  recordNumber,
} from "../lib/domain.js";
import { useAsync, useDebounced } from "../lib/useAsync.js";
import { contactsApi, itemsApi, loansApi } from "../services/api.js";

const FILTERS = ["Todos", "Ativo", "Atrasado", "Encerrado", "Perdido"];

const isOpen = (loan) => OPEN_LOAN_STATUSES.includes(loan.effective_status);

/**
 * Mesma ordem da API. Atrasados: vencimento mais antigo primeiro (mais
 * atrasados no topo). Demais: saída mais antiga primeiro, mais nova no final —
 * o id desempata saídas no mesmo dia, então o recém-criado fica por último.
 */
function sortLoans(loans, filter) {
  const list = [...loans];
  if (filter === "Atrasado") return list.sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id);
  return list.sort((a, b) => a.loan_date.localeCompare(b.loan_date) || a.id - b.id);
}

function pendingBalance(loan) {
  if (!isOpen(loan)) return null;
  const partial = [...(loan.adjustments || [])].reverse().find((a) => a.adjustment_type === "Devolução Parcial");
  return partial?.description || null;
}

function parseDays(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= MIN_LOAN_DAYS && n <= MAX_LOAN_DAYS ? n : null;
}

// ---------------------------------------------------------------------------
// Ficha de empréstimo
// ---------------------------------------------------------------------------

function FichaColumn({ label, value }) {
  return (
    <div className="ficha-col">
      <div className="ficha-label">{label}</div>
      <ul className="ficha-lines" role="list">
        <li className="is-main" title={value}>
          {value}
        </li>
      </ul>
    </div>
  );
}

function LoanCard({ loan, photoUrl, onAction }) {
  const open = isOpen(loan);
  const balance = pendingBalance(loan);
  const { item, contact } = loan;

  return (
    <article className="ficha" aria-labelledby={`loan-${loan.id}-title`}>
      <header className="ficha-head">
        <div className="ficha-titles">
          <span className="ficha-number">
            {recordNumber(loan.id)} · {item.category}
          </span>
          <h2 id={`loan-${loan.id}-title`} className="ficha-title">
            {item.name}
          </h2>
          {loan.description ? <p className="ficha-desc">{loan.description}</p> : null}
          {balance ? (
            <p className="ficha-desc">
              <b>Saldo pendente:</b> {balance}
            </p>
          ) : null}
          <div className="ficha-status">
            <StatusBadge status={loan.effective_status} daysOverdue={loan.days_overdue} />
          </div>
        </div>
        <ClippedPhoto src={photoUrl} alt={`Foto de ${item.name}`} />
      </header>

      <div className="ficha-cols" style={{ "--ficha-rows": 2 }}>
        <FichaColumn label="Com" value={contact.name} />
        <FichaColumn label="Saída" value={formatDate(loan.loan_date)} />
        <FichaColumn label="Devolução prevista" value={formatDate(loan.due_date)} />
      </div>

      <p className="ficha-meta">
        {loan.effective_status === "Encerrado" ? (
          <span>
            Devolvido em <b>{formatDate(loan.return_date)}</b> · estado: <b>{loan.return_condition}</b>
          </span>
        ) : loan.effective_status === "Perdido" ? (
          <span>
            Declarado como Perdido em <b>{formatDate(loan.lost_date)}</b>
          </span>
        ) : (
          <span>Em aberto · vence às 23:59 de {formatDate(loan.due_date)}</span>
        )}
        {loan.renewals_count > 0 ? (
          <span>
            Renovações: <b>{loan.renewals_count}/{MAX_RENEWALS}</b>
          </span>
        ) : null}
      </p>

      {loan.suggest_mark_lost ? (
        <p className="ficha-callout" role="note">
          <Icon name="alert" size={15} />
          <span>Atraso superior a 30 dias · Sugestão: Declarar como Perdido</span>
        </p>
      ) : null}

      <div className="ficha-actions">
        <button type="button" className="button" onClick={() => onAction("history", loan)}>
          Ver histórico
        </button>
        {open ? (
          <>
            <button
              type="button"
              className="button"
              onClick={() => onAction("renew", loan)}
              disabled={loan.renewals_left <= 0}
              title={loan.renewals_left <= 0 ? "Limite de 3 renovações atingido (RN11)" : undefined}
            >
              Renovar
            </button>
            <button type="button" className="button button--primary" onClick={() => onAction("return", loan)}>
              Registrar devolução
            </button>
            {item.is_set ? (
              <button type="button" className="button" onClick={() => onAction("partial", loan)}>
                Devolução parcial
              </button>
            ) : null}
            <button type="button" className="button button--warn" onClick={() => onAction("lost", loan)}>
              Declarar como Perdido
            </button>
          </>
        ) : null}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Modais
// ---------------------------------------------------------------------------

function useSubmit(action, onDone) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (event) => {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      onDone(result);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function NewLoanModal({ refDate, onClose, onDone }) {
  const items = useAsync((signal) => itemsApi.list({ loanable: true }, { signal }), []);
  const contacts = useAsync((signal) => contactsApi.list({ selectable: true }, { signal }), []);
  const [itemId, setItemId] = useState("");
  const [contactId, setContactId] = useState("");
  // Padrão: hoje. Pode voltar no tempo para registrar empréstimos antigos.
  const [loanDate, setLoanDate] = useState(refDate);
  const [days, setDays] = useState("");
  const [description, setDescription] = useState("");
  const [touched, setTouched] = useState(false);

  const item = items.data?.find((i) => String(i.id) === itemId) || null;
  const defaultDays = item ? DEFAULT_LOAN_DAYS[item.category] : null;
  const daysValue = days === "" && defaultDays ? String(defaultDays) : days;
  const parsedDays = parseDays(daysValue);

  const loanDateError = !loanDate
    ? "Informe a data do empréstimo."
    : loanDate > refDate
      ? "A data do empréstimo não pode ser futura."
      : null;
  const dueDate = parsedDays && loanDate ? addDays(loanDate, parsedDays) : null;

  const { busy, error, run } = useSubmit(
    () =>
      loansApi.create(
        {
          item_id: Number(itemId),
          contact_id: Number(contactId),
          loan_date: loanDate,
          days: parsedDays,
          description: description || null,
        },
        refDate,
      ),
    onDone,
  );

  const localErrors = touched
    ? {
        item: !itemId ? "Escolha um objeto disponível." : null,
        contact: !contactId ? "Escolha um amigo." : null,
        days: !parsedDays ? `Informe um prazo entre ${MIN_LOAN_DAYS} e ${MAX_LOAN_DAYS} dias.` : null,
        loan_date: loanDateError,
      }
    : {};
  const fieldError = (name) => localErrors[name] || error?.fields?.[name === "item" ? "item_id" : name === "contact" ? "contact_id" : name];

  const submit = (event) => {
    event.preventDefault();
    setTouched(true);
    if (!itemId || !contactId || !parsedDays || loanDateError) return;
    run();
  };

  const loadingLists = items.loading || contacts.loading;
  const listError = items.error || contacts.error;

  return (
    <Modal
      as="form"
      onSubmit={submit}
      title="Novo empréstimo"
      description="Informe quando o objeto saiu (hoje ou uma data passada). O prazo padrão vem da categoria e pode ser ajustado."
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter onClose={onClose} busy={busy} submitLabel="Registrar empréstimo" />}
    >
      <FormError error={error && !error.fields?.item_id ? errorText(error) : listError?.message} />

      <div className="field">
        <label className="field__label" htmlFor="loan-item">
          Objeto disponível
        </label>
        <select
          id="loan-item"
          className="select"
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          disabled={loadingLists}
          aria-invalid={fieldError("item") ? true : undefined}
          aria-describedby="loan-item-msg"
        >
          <option value="">{items.loading ? "Carregando…" : "Selecione o objeto"}</option>
          {items.data?.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {i.category}
              {i.is_set ? " · conjunto" : ""}
            </option>
          ))}
        </select>
        <span id="loan-item-msg" className={fieldError("item") ? "field__error" : "field__hint"}>
          {fieldError("item") ||
            (items.data && items.data.length === 0 ? (
              <>
                Nenhum objeto disponível. <Link to="/acervo">Cadastre um no acervo</Link>.
              </>
            ) : (
              "Somente objetos Disponíveis e não Inutilizados (RN01)."
            ))}
        </span>
      </div>

      {item?.last_damage_alert ? (
        <p className="ficha-callout" role="note" style={{ marginTop: "var(--space-3)" }}>
          <Icon name="info" size={15} />
          <span>{item.last_damage_alert} Você ainda pode emprestar normalmente.</span>
        </p>
      ) : null}

      <div className="field">
        <label className="field__label" htmlFor="loan-contact">
          Amigo
        </label>
        <select
          id="loan-contact"
          className="select"
          value={contactId}
          onChange={(e) => setContactId(e.target.value)}
          disabled={loadingLists}
          aria-invalid={fieldError("contact") ? true : undefined}
          aria-describedby="loan-contact-msg"
        >
          <option value="">{contacts.loading ? "Carregando…" : "Selecione o amigo"}</option>
          {contacts.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <span id="loan-contact-msg" className={fieldError("contact") ? "field__error" : "field__hint"}>
          {fieldError("contact") ||
            (contacts.data && contacts.data.length === 0 ? (
              <>
                Nenhum amigo ativo. <Link to="/contatos">Cadastre um contato</Link>.
              </>
            ) : (
              "Amigos arquivados ou removidos não aparecem."
            ))}
        </span>
      </div>

      <div className="field">
        <label className="field__label" htmlFor="loan-date">
          Data do empréstimo
        </label>
        <input
          id="loan-date"
          className="input"
          type="date"
          max={refDate}
          value={loanDate}
          onChange={(e) => setLoanDate(e.target.value)}
          aria-invalid={fieldError("loan_date") ? true : undefined}
          aria-describedby="loan-date-msg"
        />
        <span id="loan-date-msg" className={fieldError("loan_date") ? "field__error" : "field__hint"}>
          {fieldError("loan_date") || "Hoje ou uma data passada, para registrar empréstimos antigos."}
        </span>
      </div>

      <div className="field">
        <label className="field__label" htmlFor="loan-days">
          Prazo em dias
        </label>
        <input
          id="loan-days"
          className="input"
          type="number"
          inputMode="numeric"
          min={MIN_LOAN_DAYS}
          max={MAX_LOAN_DAYS}
          value={daysValue}
          onChange={(e) => setDays(e.target.value)}
          aria-invalid={fieldError("days") ? true : undefined}
          aria-describedby="loan-days-msg"
        />
        <span id="loan-days-msg" className={fieldError("days") ? "field__error" : "field__hint"}>
          {fieldError("days") ||
            (item
              ? `Padrão para ${item.category}: ${defaultDays} dias. Permitido de 1 a 365.`
              : "Escolha o objeto para sugerir o prazo padrão da categoria.")}
        </span>
      </div>

      <div className="field">
        <label className="field__label" htmlFor="loan-desc">
          Descrição <span className="field__hint">(opcional)</span>
        </label>
        <textarea
          id="loan-desc"
          className="textarea"
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ex.: acompanha maleta e 3 brocas."
        />
      </div>

      {dueDate && !loanDateError ? (
        <p className="preview-line" aria-live="polite">
          <span>
            Saída <b>{formatDate(loanDate)}</b>
          </span>
          <span>
            Devolução prevista <b>{formatDate(dueDate)}</b> às 23:59
          </span>
          {dueDate < refDate ? <span>O prazo já passou: o empréstimo será registrado como Atrasado.</span> : null}
        </p>
      ) : null}
    </Modal>
  );
}

function RenewModal({ loan, refDate, onClose, onDone }) {
  const [days, setDays] = useState(String(DEFAULT_LOAN_DAYS[loan.item.category] || 7));
  const parsed = parseDays(days);
  const { busy, error, run } = useSubmit(() => loansApi.renew(loan.id, parsed, refDate), onDone);
  const confirm = useConfirmStep();

  // RN12: nova data = MAX(prazo atual, data de referência + dias).
  const candidate = parsed ? addDays(refDate, parsed) : null;
  const newDue = candidate && candidate > loan.due_date ? candidate : loan.due_date;
  const extends_ = candidate && candidate > loan.due_date;
  const exceeds = newDue > loan.max_due_date;

  return (
    <Modal
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed) confirm.ask();
      }}
      title="Renovar empréstimo"
      description={`${loan.item.name} com ${loan.contact.name} · ${plural(loan.renewals_left, "renovação restante", "renovações restantes")} de ${MAX_RENEWALS}.`}
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={<ModalFooter onClose={onClose} busy={busy} submitLabel="Renovar" />}
    >
      <FormError error={errorText(error)} />
      <div className="field">
        <label className="field__label" htmlFor="renew-days">
          Dias a partir de {formatDate(refDate)}
        </label>
        <input
          id="renew-days"
          className="input"
          type="number"
          inputMode="numeric"
          min={MIN_LOAN_DAYS}
          max={MAX_LOAN_DAYS}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          aria-invalid={!parsed ? true : undefined}
          aria-describedby="renew-days-msg"
        />
        <span id="renew-days-msg" className={!parsed ? "field__error" : "field__hint"}>
          {!parsed ? "Informe de 1 a 365 dias." : `Prazo máximo acumulado: ${formatDate(loan.max_due_date)} (365 dias da saída).`}
        </span>
      </div>
      {parsed ? (
        <p className="preview-line" aria-live="polite">
          <span>
            Prazo atual <b>{formatDate(loan.due_date)}</b>
          </span>
          <span>
            Novo prazo <b>{formatDate(newDue)}</b>
          </span>
          {!extends_ ? <span>Não amplia o prazo vigente — nada será registrado.</span> : null}
          {exceeds ? <span>Ultrapassa o limite de 365 dias — a renovação será recusada.</span> : null}
        </p>
      ) : null}

      {confirm.open ? (
        <ConfirmModal
          title="Confirmar renovação?"
          confirmLabel="Confirmar renovação"
          tone="default"
          onConfirm={() => run()}
          onClose={confirm.cancel}
          busy={busy}
          error={errorText(error)}
        >
          <p>
            O prazo de <strong>{loan.item.name}</strong> com {loan.contact.name} passa de{" "}
            <strong>{formatDate(loan.due_date)}</strong> para <strong>{formatDate(newDue)}</strong>.
          </p>
          <p>
            Isso consome 1 das {plural(loan.renewals_left, "renovação restante", "renovações restantes")} (máximo de{" "}
            {MAX_RENEWALS}).
          </p>
        </ConfirmModal>
      ) : null}
    </Modal>
  );
}

function ReturnModal({ loan, refDate, onClose, onDone }) {
  const [condition, setCondition] = useState("Sem Alteração");
  const [date, setDate] = useState(refDate);
  const { busy, error, run } = useSubmit(
    () => loansApi.returnLoan(loan.id, { return_condition: condition, return_date: date }, refDate),
    onDone,
  );
  const dateError = !date
    ? "Informe a data da devolução."
    : date > refDate
      ? "A data da devolução não pode ser futura."
      : date < loan.loan_date
        ? `A data da devolução não pode ser anterior à data do empréstimo (${formatDate(loan.loan_date)}).`
        : null;
  const dateInvalid = Boolean(dateError);
  const confirm = useConfirmStep();

  return (
    <Modal
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!dateInvalid) confirm.ask();
      }}
      title="Registrar devolução"
      description={`${loan.item.name} · com ${loan.contact.name} desde ${formatDate(loan.loan_date)}.`}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter onClose={onClose} busy={busy} submitLabel="Registrar devolução" />}
    >
      <FormError error={errorText(error)} />
      <fieldset className="radio-cards">
        <legend>Estado de devolução</legend>
        {RETURN_CONDITIONS.map((c) => (
          <label key={c.value} className="radio-card">
            <input
              type="radio"
              name="return-condition"
              value={c.value}
              checked={condition === c.value}
              onChange={() => setCondition(c.value)}
            />
            <b>{c.value}</b>
            <small>{c.hint}</small>
          </label>
        ))}
      </fieldset>
      <div className="field" style={{ marginTop: "var(--space-4)" }}>
        <label className="field__label" htmlFor="return-date">
          Data da devolução
        </label>
        <input
          id="return-date"
          className="input"
          type="date"
          min={loan.loan_date}
          max={refDate}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          aria-invalid={dateInvalid ? true : undefined}
          aria-describedby="return-date-msg"
        />
        <span id="return-date-msg" className={dateInvalid ? "field__error" : "field__hint"}>
          {dateError || `Entre ${formatDate(loan.loan_date)} (empréstimo) e hoje.`}
        </span>
      </div>

      {confirm.open ? (
        <ConfirmModal
          title="Confirmar devolução?"
          confirmLabel="Confirmar devolução"
          tone="default"
          onConfirm={() => run()}
          onClose={confirm.cancel}
          busy={busy}
          error={errorText(error)}
        >
          <p>
            O empréstimo de <strong>{loan.item.name}</strong> com {loan.contact.name} será encerrado com devolução em{" "}
            <strong>{formatDate(date)}</strong> e estado <strong>{condition}</strong>.
          </p>
          <p>O objeto volta a ficar disponível no acervo conforme o estado informado.</p>
        </ConfirmModal>
      ) : null}
    </Modal>
  );
}

function PartialReturnModal({ loan, refDate, onClose, onDone }) {
  const [description, setDescription] = useState("");
  const [touched, setTouched] = useState(false);
  const { busy, error, run } = useSubmit(() => loansApi.partialReturn(loan.id, description.trim(), refDate), onDone);
  const invalid = description.trim().length < 3;
  const confirm = useConfirmStep();

  return (
    <Modal
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (!invalid) confirm.ask();
      }}
      title="Devolução parcial"
      description="O conjunto continua emprestado como uma única unidade; registre o que voltou e o que falta (RN15)."
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter onClose={onClose} busy={busy} submitLabel="Registrar parcial" />}
    >
      <FormError error={errorText(error)} />
      <div className="field">
        <label className="field__label" htmlFor="partial-desc">
          Saldo pendente
        </label>
        <textarea
          id="partial-desc"
          className="textarea"
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ex.: devolvidos os volumes 1 a 5. Pendentes: volumes 6 e 7."
          aria-invalid={touched && invalid ? true : undefined}
          aria-describedby="partial-desc-msg"
        />
        <span id="partial-desc-msg" className={touched && invalid ? "field__error" : "field__hint"}>
          {touched && invalid ? "Descreva o saldo pendente do conjunto." : "Aparece na ficha e no histórico."}
        </span>
      </div>

      {confirm.open ? (
        <ConfirmModal
          title="Confirmar devolução parcial?"
          confirmLabel="Confirmar registro"
          tone="default"
          onConfirm={() => run()}
          onClose={confirm.cancel}
          busy={busy}
          error={errorText(error)}
        >
          <p>
            O empréstimo de <strong>{loan.item.name}</strong> continua em aberto e a ficha passa a exibir o saldo
            pendente:
          </p>
          <p>
            <strong>{description.trim()}</strong>
          </p>
        </ConfirmModal>
      ) : null}
    </Modal>
  );
}

function LostModal({ loan, refDate, onClose, onDone }) {
  const [date, setDate] = useState(refDate);
  const [touched, setTouched] = useState(false);
  const { busy, error, run } = useSubmit(() => loansApi.markLost(loan.id, date, refDate), onDone);
  const dateError = !date
    ? "Informe a data da perda."
    : date > refDate
      ? "A data da perda não pode ser futura."
      : date < loan.loan_date
        ? `A data da perda não pode ser anterior à data do empréstimo (${formatDate(loan.loan_date)}).`
        : null;
  const showError = touched && dateError;

  return (
    <ConfirmModal
      title="Declarar como Perdido?"
      confirmLabel="Declarar como Perdido"
      onConfirm={() => {
        setTouched(true);
        if (!dateError) run();
      }}
      onClose={onClose}
      busy={busy}
      error={errorText(error)}
    >
      <p>
        <strong>{loan.item.name}</strong> não será devolvido por {loan.contact.name}. O empréstimo é encerrado como
        Perdido na data abaixo e o objeto fica bloqueado até que você registre uma recuperação no acervo.
      </p>
      <div className="field">
        <label className="field__label" htmlFor="lost-date">
          Data da perda
        </label>
        <input
          id="lost-date"
          className="input"
          type="date"
          min={loan.loan_date}
          max={refDate}
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setTouched(true);
          }}
          aria-invalid={showError ? true : undefined}
          aria-describedby="lost-date-msg"
        />
        <span id="lost-date-msg" className={showError ? "field__error" : "field__hint"}>
          {showError || `Entre ${formatDate(loan.loan_date)} (empréstimo) e hoje.`}
        </span>
      </div>
      {loan.days_overdue > 0 ? <p>Atraso atual: {plural(loan.days_overdue, "dia", "dias")}.</p> : null}
    </ConfirmModal>
  );
}

const SUCCESS = {
  new: "Empréstimo registrado.",
  renew: (l) => `Empréstimo renovado. Novo prazo: ${formatDate(l.due_date)}.`,
  return: "Devolução registrada.",
  partial: "Devolução parcial registrada. O empréstimo continua em aberto.",
  lost: "Empréstimo declarado como Perdido.",
};

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

export default function Loans() {
  const { simulatedDate } = useSimulation();
  const { refresh: refreshReminders } = useReminders();
  const navigate = useNavigate();
  const [filter, setFilter] = useState("Todos");
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search.trim());
  const [modal, setModal] = useState(null); // { type, loan? }
  const { notify } = useToast();

  const loans = useAsync(
    (signal) =>
      loansApi.list(simulatedDate, { status: filter === "Todos" ? undefined : filter, search: debounced }, { signal }),
    [simulatedDate, filter, debounced],
  );
  // Fotos vêm do cadastro do objeto (o resumo do empréstimo não as traz).
  const items = useAsync((signal) => itemsApi.list({}, { signal }), []);
  const photos = useMemo(() => new Map((items.data || []).map((i) => [i.id, i.photo_url])), [items.data]);

  const list = useMemo(() => sortLoans(loans.data || [], filter), [loans.data, filter]);

  const close = () => setModal(null);
  const done = (type) => (result) => {
    setModal(null);
    const msg = SUCCESS[type];
    notify(typeof msg === "function" ? msg(result) : msg);
    loans.reload();
    if (type === "new") items.reload();
    refreshReminders();
  };

  const onAction = (type, loan) => {
    if (type === "history") navigate(`/historico?objeto=${loan.item.id}`);
    else setModal({ type, loan });
  };

  const hasQuery = filter !== "Todos" || debounced;

  return (
    <>
      <PageHeader
        title="Empréstimos"
        description={`Fichas avaliadas em ${formatDate(simulatedDate)}. Prazos vencem às 23:59:59 de Brasília.`}
      >
        <button type="button" className="button" onClick={() => setModal({ type: "new" })}>
          <Icon name="plus" size={16} />
          Novo empréstimo
        </button>
      </PageHeader>

      <div className="toolbar">
        <SearchField
          id="loan-search"
          label="Buscar por objeto ou amigo"
          value={search}
          onChange={setSearch}
          placeholder="Buscar por objeto ou amigo"
        />
        <SegmentedFilter name="loan-status" legend="Situação" options={FILTERS} value={filter} onChange={setFilter} />
        {loans.data ? (
          <span className="toolbar__count" aria-live="polite">
            {plural(list.length, "ficha", "fichas")}
          </span>
        ) : null}
      </div>

      <ListState
        loading={loans.loading && !loans.data}
        skeleton="loan"
        error={!loans.data ? loans.error : null}
        empty={loans.data && list.length === 0}
        emptyTitle={hasQuery ? "Nenhum empréstimo encontrado" : "Nenhum empréstimo registrado"}
        emptyText={hasQuery ? "Experimente outra busca ou situação." : "Registre o primeiro com “Novo empréstimo”."}
        onRetry={loans.reload}
      />

      {list.length > 0 ? (
        <div className="card-grid" aria-busy={loans.loading || undefined}>
          {list.map((loan) => (
            <LoanCard key={loan.id} loan={loan} photoUrl={photos.get(loan.item.id)} onAction={onAction} />
          ))}
        </div>
      ) : null}

      {modal?.type === "new" ? <NewLoanModal refDate={simulatedDate} onClose={close} onDone={done("new")} /> : null}
      {modal?.type === "renew" ? (
        <RenewModal loan={modal.loan} refDate={simulatedDate} onClose={close} onDone={done("renew")} />
      ) : null}
      {modal?.type === "return" ? (
        <ReturnModal loan={modal.loan} refDate={simulatedDate} onClose={close} onDone={done("return")} />
      ) : null}
      {modal?.type === "partial" ? (
        <PartialReturnModal loan={modal.loan} refDate={simulatedDate} onClose={close} onDone={done("partial")} />
      ) : null}
      {modal?.type === "lost" ? (
        <LostModal loan={modal.loan} refDate={simulatedDate} onClose={close} onDone={done("lost")} />
      ) : null}
    </>
  );
}
