import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../components/Icon.jsx";
import Modal, {
  ChangeList,
  ConfirmModal,
  FormError,
  ModalFooter,
  diffFields,
  useConfirmStep,
} from "../components/Modal.jsx";
import PageHeader from "../components/PageHeader.jsx";
import SparkleStars from "../components/SparkleStars.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import { ListState, SearchField, SegmentedFilter } from "../components/Toolbar.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { errorText, plural, recordNumber } from "../lib/domain.js";
import {
  CPF_MAX_LENGTH,
  PHONE_MAX_LENGTH,
  formatCpf,
  formatPhone,
  isValidCpf,
  onlyDigits,
  phoneError,
} from "../lib/format.js";
import { useAsync, useDebounced } from "../lib/useAsync.js";
import { contactsApi } from "../services/api.js";
import "./Contacts.css";

const FILTERS = [
  { value: "active", label: "Ativos" },
  { value: "archived", label: "Arquivados" },
  { value: "all", label: "Todos" },
];

const FRIENDSHIP_LABEL = { 1: "Conhecido", 2: "Amigo", 3: "Bom amigo", 4: "Amigo do peito" };

// ---------------------------------------------------------------------------
// Ficha do amigo
// ---------------------------------------------------------------------------

function ContactCard({ contact, onAction }) {
  const removed = contact.anonymized;
  const hasHistory = contact.loans_count > 0;
  const canDelete = !hasHistory;

  return (
    <article
      className={`ficha contact-card${contact.archived ? " ficha--muted" : ""}`}
      aria-labelledby={`contact-${contact.id}-title`}
    >
      <header className="contact-card__head">
        <span className="ficha-number">{recordNumber(contact.id)} · Contato</span>
        {removed ? (
          <StatusBadge status="Perdido" label="Dados removidos" />
        ) : contact.archived ? (
          <StatusBadge status="Arquivado" />
        ) : null}
      </header>

      <div className="contact-card__identity">
        <h2 id={`contact-${contact.id}-title`} className="ficha-title">
          {contact.name}
        </h2>
        <div className="contact-card__friendship">
          <SparkleStars value={contact.friendship_level} max={4} label="Nível de amizade" />
          <span>{FRIENDSHIP_LABEL[contact.friendship_level]}</span>
        </div>
      </div>

      <dl className="contact-card__data">
        <div>
          <dt>Telefone</dt>
          <dd>{contact.phone ? <a href={`tel:${onlyDigits(contact.phone)}`}>{formatPhone(contact.phone)}</a> : "—"}</dd>
        </div>
        <div>
          <dt>E-mail</dt>
          <dd>{contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : "—"}</dd>
        </div>
        {contact.cpf ? (
          <div>
            <dt>CPF</dt>
            <dd>{formatCpf(contact.cpf)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Empréstimos</dt>
          <dd>
            {contact.loans_count} no total · {contact.valid_loans_count} devolvidos
            {contact.open_loans_count ? ` · ${contact.open_loans_count} em aberto` : ""}
            {contact.lost_loans_count ? ` · ${contact.lost_loans_count} perdidos` : ""}
          </dd>
        </div>
      </dl>

      <div className="ficha-actions">
        <button type="button" className="button" onClick={() => onAction("history", contact)} disabled={!hasHistory}>
          Histórico
        </button>
        {!removed ? (
          <button type="button" className="button" onClick={() => onAction("edit", contact)}>
            Editar
          </button>
        ) : null}
        {!removed ? (
          contact.archived ? (
            <button type="button" className="button" onClick={() => onAction("unarchive", contact)}>
              Desarquivar
            </button>
          ) : (
            <button
              type="button"
              className="button"
              onClick={() => onAction("archive", contact)}
              disabled={contact.open_loans_count > 0}
              title={contact.open_loans_count > 0 ? "Há empréstimos em andamento (RN03)" : undefined}
            >
              Arquivar
            </button>
          )
        ) : null}
        {canDelete ? (
          <button type="button" className="button button--warn" onClick={() => onAction("delete", contact)}>
            Excluir
          </button>
        ) : !removed ? (
          <button
            type="button"
            className="button button--warn"
            onClick={() => onAction("anonymize", contact)}
          >
            Remover dados (LGPD)
          </button>
        ) : null}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Modais
// ---------------------------------------------------------------------------

const CONTACT_FIELDS = [
  { key: "name", label: "Nome" },
  { key: "phone", label: "Telefone", format: (v) => formatPhone(v || "") },
  { key: "email", label: "E-mail" },
  { key: "cpf", label: "CPF", format: (v) => formatCpf(v || "") },
];

// Obrigatórios: nome e telefone (vazio ou só espaços não passa). E-mail e CPF
// são opcionais, mas validados quando preenchidos.
function validateContact(form) {
  const errors = {};
  if (form.name.trim().length < 2) errors.name = "Informe o nome (mínimo de 2 caracteres).";
  const phone = phoneError(form.phone);
  if (phone) errors.phone = phone;
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = "Informe um e-mail válido.";
  if (onlyDigits(form.cpf) && !isValidCpf(form.cpf)) errors.cpf = "CPF inválido. Confira os 11 dígitos.";
  return errors;
}

const MASKS = { phone: formatPhone, cpf: formatCpf };

function ContactFormModal({ contact, onClose, onDone }) {
  const editing = Boolean(contact);
  const [form, setForm] = useState({
    name: contact?.name || "",
    phone: formatPhone(contact?.phone || ""),
    email: contact?.email || "",
    cpf: formatCpf(contact?.cpf || ""),
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState(null);
  const confirm = useConfirmStep();

  // Máscara aplicada a cada tecla; limpa o erro do campo assim que ele muda.
  const set = (field) => (e) => {
    const mask = MASKS[field];
    const value = mask ? mask(e.target.value) : e.target.value;
    setForm((f) => ({ ...f, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };
  const payload = {
    name: form.name.trim(),
    phone: onlyDigits(form.phone),
    email: form.email.trim().toLowerCase() || null,
    cpf: onlyDigits(form.cpf) || null,
  };

  const save = async () => {
    setBusy(true);
    setApiError(null);
    try {
      const saved = editing ? await contactsApi.update(contact.id, payload) : await contactsApi.create(payload);
      onDone(saved);
    } catch (err) {
      setApiError(err);
      if (err.fields) setErrors(err.fields);
      setBusy(false);
      confirm.cancel();
    }
  };

  const submit = (event) => {
    event.preventDefault();
    const found = validateContact(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    // Edição: explica o que muda e só envia o PUT após "Confirmar".
    if (editing) confirm.ask();
    else save();
  };

  const field = (name, label, props = {}) => (
    <div className="field">
      <label className="field__label" htmlFor={`contact-${name}`}>
        {label}
      </label>
      <input
        id={`contact-${name}`}
        className="input"
        value={form[name]}
        onChange={set(name)}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `contact-${name}-msg` : undefined}
        aria-required={props.required ? true : undefined}
        {...props}
        required={undefined}
      />
      {errors[name] ? (
        <span id={`contact-${name}-msg`} className="field__error">
          {errors[name]}
        </span>
      ) : null}
    </div>
  );

  return (
    <Modal
      as="form"
      onSubmit={submit}
      title={editing ? "Editar contato" : "Novo contato"}
      description="Nome e telefone são obrigatórios. E-mail, telefone e CPF não podem repetir entre os seus contatos."
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={<ModalFooter onClose={onClose} busy={busy} submitLabel={editing ? "Salvar alterações" : "Cadastrar contato"} />}
    >
      <FormError error={apiError && !apiError.fields ? errorText(apiError) : null} />
      {field("name", "Nome", { maxLength: 120, autoComplete: "name", autoFocus: true, required: true })}
      {field("phone", "Telefone", {
        type: "tel",
        inputMode: "numeric",
        maxLength: PHONE_MAX_LENGTH,
        autoComplete: "tel-national",
        placeholder: "(11) 98765-4321",
        required: true,
      })}
      {field("email", "E-mail (opcional)", { type: "email", inputMode: "email", autoComplete: "email", maxLength: 254 })}
      {field("cpf", "CPF (opcional)", { inputMode: "numeric", maxLength: CPF_MAX_LENGTH, placeholder: "000.000.000-00", autoComplete: "off" })}

      {confirm.open ? (
        <ConfirmModal
          title="Confirmar edição do contato?"
          confirmLabel="Confirmar e salvar"
          tone="default"
          onConfirm={save}
          onClose={confirm.cancel}
          busy={busy}
        >
          <p>
            As alterações abaixo serão gravadas no contato <strong>{contact.name}</strong> e aparecerão em todos os
            empréstimos e no histórico dele.
          </p>
          <ChangeList changes={diffFields(CONTACT_FIELDS, contact, payload)} />
        </ConfirmModal>
      ) : null}
    </Modal>
  );
}

const CONFIRMS = {
  archive: {
    title: "Arquivar contato?",
    label: "Arquivar",
    tone: "default",
    body: (c) => (
      <p>
        <strong>{c.name}</strong> deixa de aparecer na escolha de novos empréstimos. O histórico continua consultável e
        você pode desarquivar quando quiser.
      </p>
    ),
    run: (c) => contactsApi.archive(c.id),
    done: (c) => `${c.name} arquivado.`,
  },
  unarchive: {
    title: "Desarquivar contato?",
    label: "Confirmar e desarquivar",
    tone: "default",
    body: (c) => (
      <p>
        <strong>{c.name}</strong> volta a ficar ativo e pode ser escolhido novamente em novos empréstimos.
      </p>
    ),
    run: (c) => contactsApi.unarchive(c.id),
    done: (c) => `${c.name} desarquivado.`,
  },
  delete: {
    title: "Excluir contato?",
    label: "Excluir definitivamente",
    body: (c) => (
      <p>
        <strong>{c.name}</strong> não tem empréstimos registrados e será excluído definitivamente.
      </p>
    ),
    run: (c) => contactsApi.remove(c.id),
    done: (c) => `${c.name} excluído.`,
  },
  anonymize: {
    title: "Remover dados pessoais (LGPD)?",
    label: "Remover dados",
    body: (c) => (
      <>
        <p>
          Nome, telefone e e-mail de <strong>{c.name}</strong> serão apagados. Os empréstimos permanecem no histórico,
          exibidos como <strong>“Contato Removido”</strong>.
        </p>
        <p>Esta ação é irreversível e o contato não poderá receber novos empréstimos.</p>
      </>
    ),
    run: (c) => contactsApi.anonymize(c.id),
    done: () => "Dados pessoais removidos. O histórico agora exibe “Contato Removido”.",
  },
};

function ContactConfirm({ type, contact, onClose, onDone }) {
  const config = CONFIRMS[type];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await config.run(contact);
      onDone(config.done(contact));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <ConfirmModal
      title={config.title}
      confirmLabel={config.label}
      tone={config.tone || "danger"}
      onConfirm={confirm}
      onClose={onClose}
      busy={busy}
      error={error}
    >
      {config.body(contact)}
    </ConfirmModal>
  );
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

export default function Contacts() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("active");
  const debounced = useDebounced(search.trim());
  const [modal, setModal] = useState(null);
  const { notify } = useToast();

  const contacts = useAsync(
    (signal) =>
      contactsApi.list(
        { search: debounced, archived: filter === "all" ? undefined : filter === "archived" },
        { signal },
      ),
    [debounced, filter],
  );

  const close = () => setModal(null);
  const finish = (text) => {
    setModal(null);
    notify(text);
    contacts.reload();
  };

  const onAction = (type, contact) => {
    if (type === "history") return navigate(`/historico?amigo=${contact.id}`);
    // Toda alteração/exclusão passa por um modal de confirmação.
    setModal({ type, contact });
  };

  const list = contacts.data || [];

  return (
    <>
      <PageHeader
        title="Contatos"
        description="As estrelas mostram o nível de amizade, pela quantidade de empréstimos devolvidos (1 a 4)."
      >
        <button type="button" className="button" onClick={() => setModal({ type: "new" })}>
          <Icon name="plus" size={16} />
          Novo contato
        </button>
      </PageHeader>

      <div className="toolbar">
        <SearchField id="contact-search" label="Buscar contato" value={search} onChange={setSearch}
          placeholder="Buscar por nome, telefone ou e-mail" />
        <SegmentedFilter name="contact-filter" legend="Mostrar" options={FILTERS} value={filter} onChange={setFilter} />
        {contacts.data ? (
          <span className="toolbar__count" aria-live="polite">{plural(list.length, "contato", "contatos")}</span>
        ) : null}
      </div>

      <ListState
        loading={contacts.loading && !contacts.data}
        skeleton="contact"
        error={!contacts.data ? contacts.error : null}
        empty={contacts.data && list.length === 0}
        emptyTitle={debounced || filter !== "active" ? "Nenhum contato encontrado" : "Nenhum contato cadastrado"}
        emptyText={debounced ? "Experimente outra busca." : "Cadastre um amigo para associá-lo aos empréstimos."}
        onRetry={contacts.reload}
      />

      {list.length > 0 ? (
        <div className="card-grid" aria-busy={contacts.loading || undefined}>
          {list.map((c) => (
            <ContactCard key={c.id} contact={c} onAction={onAction} />
          ))}
        </div>
      ) : null}

      {modal?.type === "new" ? (
        <ContactFormModal onClose={close} onDone={(c) => finish(`${c.name} cadastrado.`)} />
      ) : null}
      {modal?.type === "edit" ? (
        <ContactFormModal contact={modal.contact} onClose={close} onDone={(c) => finish(`${c.name} atualizado.`)} />
      ) : null}
      {modal && CONFIRMS[modal.type] ? (
        <ContactConfirm type={modal.type} contact={modal.contact} onClose={close} onDone={finish} />
      ) : null}
    </>
  );
}
