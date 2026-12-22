import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import ClippedPhoto from "../components/ClippedPhoto.jsx";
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
import SafeImage from "../components/SafeImage.jsx";
import SparkleStars from "../components/SparkleStars.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import { FilterSelect, ListState, SearchField, SegmentedFilter } from "../components/Toolbar.jsx";
import { useReminders } from "../contexts/RemindersContext.jsx";
import { useSimulation } from "../contexts/SimulationContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { formatDate } from "../lib/dates.js";
import {
  CATEGORIES,
  CONSERVATION_STARS,
  CONSERVATION_STATES,
  ITEM_STATUSES,
  OPEN_LOAN_STATUSES,
  errorText,
  plural,
  recordNumber,
} from "../lib/domain.js";
import { useAsync, useDebounced } from "../lib/useAsync.js";
import { itemsApi, loansApi } from "../services/api.js";

const MIN_CARD_ROWS = 4;

function returnText(loan) {
  if (loan.return_date) return formatDate(loan.return_date);
  if (loan.effective_status === "Perdido") return "Perdido";
  if (loan.effective_status === "Atrasado") return "Atrasado";
  return "Em aberto";
}

// ---------------------------------------------------------------------------
// Ficha de acervo (cartão de biblioteca)
// ---------------------------------------------------------------------------

function CardColumn({ label, rows, render }) {
  const blanks = Math.max(0, MIN_CARD_ROWS - rows.length);
  return (
    <div className="ficha-col">
      <div className="ficha-label">{label}</div>
      <ul className="ficha-lines" role="list">
        {rows.map((loan) => {
          const text = render(loan);
          const open = OPEN_LOAN_STATUSES.includes(loan.effective_status);
          return (
            <li key={loan.id} className={open ? "is-main" : undefined} title={text}>
              {text}
            </li>
          );
        })}
        {Array.from({ length: blanks }, (_, i) => (
          <li key={`blank-${i}`} aria-hidden="true" />
        ))}
      </ul>
    </div>
  );
}

function ItemCard({ item, loans, onAction }) {
  const archived = item.status === "Arquivado";
  return (
    <article className={`ficha${archived ? " ficha--muted" : ""}`} aria-labelledby={`item-${item.id}-title`}>
      <header className="ficha-head">
        <div className="ficha-titles">
          <span className="ficha-number">{recordNumber(item.id)} · {item.code}</span>
          <h2 id={`item-${item.id}-title`} className="ficha-title">
            {item.name}
          </h2>
          <p className="ficha-category">
            {item.category}
            {item.is_set ? ` · Conjunto${item.set_size ? ` de ${item.set_size} peças` : ""}` : ""}
          </p>
          <p className="ficha-condition">
            Conservação: <b>{item.conservation_state}</b>
          </p>
          <SparkleStars
            value={item.conservation_stars ?? CONSERVATION_STARS[item.conservation_state]}
            max={5}
            label={`Conservação ${item.conservation_state}`}
          />
          <div className="ficha-status">
            <StatusBadge status={item.status} />
          </div>
        </div>
        <ClippedPhoto src={item.photo_url} alt={`Foto de ${item.name}`} />
      </header>

      {item.description ? <p className="ficha-desc">{item.description}</p> : null}

      <div
        className="ficha-cols"
        aria-label={`Cartão de empréstimos de ${item.name}`}
        style={{ "--ficha-rows": 1 + Math.max(MIN_CARD_ROWS, loans.length) }}
      >
        <CardColumn label="Nome" rows={loans} render={(l) => l.contact.name} />
        <CardColumn label="Saída" rows={loans} render={(l) => formatDate(l.loan_date)} />
        <CardColumn label="Devolução" rows={loans} render={returnText} />
      </div>
      {loans.length === 0 ? <p className="ficha-meta">Ainda não foi emprestado.</p> : null}

      {item.last_damage_alert ? (
        <p className="ficha-callout ficha-callout--info" role="note">
          <Icon name="info" size={15} />
          <span>{item.last_damage_alert}</span>
        </p>
      ) : null}
      {item.conservation_state === "Inutilizado" && !archived ? (
        <p className="ficha-callout" role="note">
          <Icon name="alert" size={15} />
          <span>Inutilizado: bloqueado para empréstimos até a conservação ser editada.</span>
        </p>
      ) : null}

      <div className="ficha-actions">
        <button type="button" className="button" onClick={() => onAction("history", item)}>
          Histórico
        </button>
        <button type="button" className="button" onClick={() => onAction("edit", item)}>
          Editar
        </button>
        {archived ? (
          <button type="button" className="button" onClick={() => onAction("unarchive", item)}>
            Desarquivar
          </button>
        ) : (
          <button
            type="button"
            className="button button--warn"
            onClick={() => onAction("remove", item)}
            disabled={item.status !== "Disponível"}
            title={
              item.status === "Emprestado"
                ? "Objeto com empréstimo em andamento (RN03)"
                : item.status === "Perdido"
                  ? "Registre a recuperação antes de arquivar"
                  : undefined
            }
          >
            Arquivar / remover
          </button>
        )}
        {item.status === "Perdido" ? (
          <button type="button" className="button button--primary" onClick={() => onAction("recover", item)}>
            Registrar recuperação
          </button>
        ) : null}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Modais
// ---------------------------------------------------------------------------

const EMPTY_FORM = {
  name: "",
  category: "Ferramentas",
  photo_url: "",
  description: "",
  conservation_state: "Bom",
  is_set: false,
  set_size: "",
};

// Foto enviada pelo upload (servida pela API) × URL externa digitada.
const isUploaded = (url) => Boolean(url) && url.startsWith("/uploads/");
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX_MB = 5;
const PHOTO_SOURCES = [
  { value: "file", label: "Enviar arquivo" },
  { value: "url", label: "Endereço (URL)" },
];
const photoLabel = (url) => (!url ? "" : isUploaded(url) ? "arquivo enviado" : url);

function photoFileError(file) {
  if (!PHOTO_TYPES.includes(file.type)) return "Formato não permitido. Escolha uma imagem JPEG, PNG ou WebP.";
  if (file.size > PHOTO_MAX_MB * 1024 * 1024) return `A imagem tem ${(file.size / 1024 / 1024).toFixed(1)} MB; o limite é ${PHOTO_MAX_MB} MB.`;
  if (file.size === 0) return "O arquivo escolhido está vazio.";
  return null;
}

function toForm(item) {
  if (!item) return EMPTY_FORM;
  return {
    name: item.name,
    category: item.category,
    photo_url: item.photo_url && !isUploaded(item.photo_url) ? item.photo_url : "",
    description: item.description || "",
    conservation_state: item.conservation_state,
    is_set: item.is_set,
    set_size: item.set_size ? String(item.set_size) : "",
  };
}

const yesNo = (v) => (v ? "Sim" : "Não");
const ITEM_FIELDS = [
  { key: "name", label: "Nome" },
  { key: "category", label: "Categoria" },
  { key: "conservation_state", label: "Conservação" },
  { key: "photo_url", label: "Foto", format: photoLabel },
  { key: "description", label: "Descrição" },
  { key: "is_set", label: "Conjunto", format: yesNo },
  { key: "set_size", label: "Peças", format: (v) => (v ? String(v) : "") },
];

function validateItem(form) {
  const errors = {};
  if (form.name.trim().length < 2) errors.name = "Informe o nome do objeto (mínimo de 2 caracteres).";
  if (form.photo_source === "url" && form.photo_url.trim() && !/^https?:\/\/\S+$/i.test(form.photo_url.trim()))
    errors.photo_url = "Use um endereço de imagem começando com http:// ou https://.";
  if (form.is_set && form.set_size) {
    const n = Number(form.set_size);
    if (!Number.isInteger(n) || n < 2 || n > 1000) errors.set_size = "Informe de 2 a 1000 peças.";
  }
  return errors;
}

function ItemFormModal({ item, onClose, onDone }) {
  const editing = Boolean(item);
  const [form, setForm] = useState(() => ({
    ...toForm(item),
    photo_source: item?.photo_url && !isUploaded(item.photo_url) ? "url" : "file",
  }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [file, setFile] = useState(null);
  const [removeCurrent, setRemoveCurrent] = useState(false);
  const confirm = useConfirmStep();
  const currentPhoto = item?.photo_url || null;

  const set = (field) => (e) => {
    const value = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const pickFile = (e) => {
    const chosen = e.target.files?.[0] || null;
    e.target.value = ""; // permite escolher o mesmo arquivo de novo
    if (!chosen) return;
    const problem = photoFileError(chosen);
    setErrors((prev) => ({ ...prev, file: problem || undefined }));
    setFile(problem ? null : chosen);
    if (!problem) setRemoveCurrent(false);
  };

  // Pré-visualização local do arquivo escolhido (liberada ao trocar/fechar).
  const [filePreview, setFilePreview] = useState(null);
  useEffect(() => {
    if (!file) {
      setFilePreview(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Arquivo: o PUT mantém a foto atual (ou a remove) e o upload substitui depois.
  // URL: vale o endereço digitado (em branco = sem foto).
  const photoUrl =
    form.photo_source === "url"
      ? form.photo_url.trim() || null
      : file
        ? currentPhoto
        : removeCurrent
          ? null
          : currentPhoto;

  const payload = {
    name: form.name.trim(),
    category: form.category,
    photo_url: photoUrl,
    description: form.description.trim() || null,
    conservation_state: form.conservation_state,
    is_set: form.is_set,
    set_size: form.is_set && form.set_size ? Number(form.set_size) : null,
  };

  const save = async () => {
    setBusy(true);
    setApiError(null);
    try {
      const saved = editing ? await itemsApi.update(item.id, payload) : await itemsApi.create(payload);
      if (file && form.photo_source === "file") {
        try {
          onDone(await itemsApi.uploadPhoto(saved.id, file));
        } catch (uploadErr) {
          // Os dados já foram salvos; só a foto falhou — avisa sem perder o cadastro.
          onDone(saved, `${saved.name} foi salvo, mas a foto não foi enviada: ${errorText(uploadErr)}`);
        }
        return;
      }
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
    const found = validateItem(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    // Edição: explica o que muda e só envia o PUT após "Confirmar".
    if (editing) confirm.ask();
    else save();
  };

  const photoChanges = () => {
    const changes = diffFields(ITEM_FIELDS, item, payload).filter((c) => c.label !== "Foto");
    if (file && form.photo_source === "file") {
      changes.push({ label: "Foto", before: photoLabel(currentPhoto), after: `novo arquivo: ${file.name}` });
    } else if ((currentPhoto || null) !== payload.photo_url) {
      changes.push({ label: "Foto", before: photoLabel(currentPhoto), after: photoLabel(payload.photo_url) });
    }
    return changes;
  };

  const preview =
    form.photo_source === "file" ? filePreview || (removeCurrent ? null : currentPhoto) : payload.photo_url;

  const err = (name) => errors[name];
  const describe = (name) => (err(name) ? `${name}-msg` : undefined);
  const freesItem = editing && item.conservation_state === "Inutilizado" && form.conservation_state !== "Inutilizado";

  return (
    <Modal
      as="form"
      onSubmit={submit}
      title={editing ? "Editar objeto" : "Novo objeto"}
      description={editing ? `${item.code} · a situação muda apenas pelas ações próprias.` : "Cadastre um objeto do seu acervo."}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter onClose={onClose} busy={busy} submitLabel={editing ? "Salvar alterações" : "Cadastrar objeto"} />}
    >
      <FormError error={apiError && !apiError.fields ? errorText(apiError) : null} />

      <div className="field">
        <label className="field__label" htmlFor="item-name">Nome</label>
        <input id="item-name" className="input" value={form.name} onChange={set("name")} maxLength={120}
          aria-invalid={err("name") ? true : undefined} aria-describedby={describe("name")} aria-required="true" autoFocus />
        {err("name") ? <span id="name-msg" className="field__error">{err("name")}</span> : null}
      </div>

      <div className="field-row">
        <div className="field">
          <label className="field__label" htmlFor="item-category">Categoria</label>
          <select id="item-category" className="select" value={form.category} onChange={set("category")}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="item-conservation">
            {editing ? "Conservação" : "Conservação inicial"}
          </label>
          <select id="item-conservation" className="select" value={form.conservation_state} onChange={set("conservation_state")}>
            {CONSERVATION_STATES.map((c) => (
              <option key={c} value={c}>
                {c} · {CONSERVATION_STARS[c]} de 5
              </option>
            ))}
          </select>
        </div>
      </div>
      {freesItem ? (
        <p className="field__hint" style={{ marginTop: "var(--space-2)" }}>
          Ao salvar, o objeto deixa de ser Inutilizado e volta a poder ser emprestado (RN14).
        </p>
      ) : null}

      <div className="field photo-picker">
        <span className="field__label" id="item-photo-label">
          Foto <span className="field__hint">(opcional)</span>
        </span>
        <div className="photo-picker__body">
          <div className="photo-picker__preview">
            {preview ? (
              <SafeImage src={preview} alt="Pré-visualização da foto do objeto" />
            ) : (
              <span className="photo-picker__empty">sem foto</span>
            )}
          </div>

          <div className="photo-picker__controls">
            <SegmentedFilter
              name="photo-source"
              legend="Origem da foto"
              options={PHOTO_SOURCES}
              value={form.photo_source}
              onChange={(v) => setForm((f) => ({ ...f, photo_source: v }))}
            />

            {form.photo_source === "file" ? (
              <>
                <input
                  id="item-photo-file"
                  className="visually-hidden photo-picker__input"
                  type="file"
                  accept={PHOTO_TYPES.join(",")}
                  onChange={pickFile}
                  aria-invalid={err("file") ? true : undefined}
                  aria-describedby="file-msg"
                />
                <div className="photo-picker__actions">
                  <label htmlFor="item-photo-file" className="button button--small">
                    <Icon name="plus" size={15} />
                    {file || currentPhoto ? "Trocar imagem…" : "Escolher imagem…"}
                  </label>
                  {file ? (
                    <button type="button" className="button button--ink button--small" onClick={() => setFile(null)}>
                      Desfazer
                    </button>
                  ) : currentPhoto && !removeCurrent ? (
                    <button type="button" className="button button--warn button--small" onClick={() => setRemoveCurrent(true)}>
                      Remover foto
                    </button>
                  ) : null}
                </div>
                <span id="file-msg" className={err("file") ? "field__error" : "field__hint"}>
                  {err("file") ||
                    (file
                      ? `${file.name} · ${(file.size / 1024).toFixed(0)} KB — enviado ao salvar.`
                      : removeCurrent
                        ? "A foto atual será removida ao salvar."
                        : `JPEG, PNG ou WebP, até ${PHOTO_MAX_MB} MB.`)}
                </span>
              </>
            ) : (
              <>
                <label className="visually-hidden" htmlFor="item-photo">Endereço da imagem</label>
                <input id="item-photo" className="input" type="url" inputMode="url" value={form.photo_url}
                  onChange={set("photo_url")} placeholder="https://…" maxLength={2048}
                  aria-invalid={err("photo_url") ? true : undefined} aria-describedby="photo_url-msg" />
                <span id="photo_url-msg" className={err("photo_url") ? "field__error" : "field__hint"}>
                  {err("photo_url") || "Endereço http(s) de uma imagem. Em branco, o objeto fica sem foto."}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="field">
        <label className="field__label" htmlFor="item-desc">
          Descrição <span className="field__hint">(opcional)</span>
        </label>
        <textarea id="item-desc" className="textarea" maxLength={1000} value={form.description} onChange={set("description")} />
      </div>

      <div className="field">
        <label className="check-line">
          <input type="checkbox" checked={form.is_set} onChange={set("is_set")}
            disabled={editing && item.status === "Emprestado"} />
          <span>
            É um conjunto (ex.: coleção de livros) — cadastrado como unidade única e aceita devolução parcial.
          </span>
        </label>
      </div>
      {form.is_set ? (
        <div className="field">
          <label className="field__label" htmlFor="item-set-size">
            Quantidade de peças <span className="field__hint">(opcional)</span>
          </label>
          <input id="item-set-size" className="input" type="number" inputMode="numeric" min={2} max={1000}
            value={form.set_size} onChange={set("set_size")}
            aria-invalid={err("set_size") ? true : undefined} aria-describedby={describe("set_size")} />
          {err("set_size") ? <span id="set_size-msg" className="field__error">{err("set_size")}</span> : null}
        </div>
      ) : null}

      {confirm.open ? (
        <ConfirmModal
          title="Confirmar edição do objeto?"
          confirmLabel="Confirmar e salvar"
          tone="default"
          onConfirm={save}
          onClose={confirm.cancel}
          busy={busy}
        >
          <p>
            As alterações abaixo serão gravadas na ficha de <strong>{item.name}</strong> ({item.code}).
          </p>
          <ChangeList changes={photoChanges()} />
          {freesItem ? <p>O objeto deixa de ser Inutilizado e volta a poder ser emprestado (RN14).</p> : null}
        </ConfirmModal>
      ) : null}
    </Modal>
  );
}

/**
 * Arquivar / remover (RN03): sem histórico → pode excluir; com histórico → só arquivar.
 * Se a API recusar a exclusão (action="archive"), a caixa passa a oferecer o arquivamento.
 */
function RemoveItemModal({ item, hasHistory, onClose, onDone }) {
  const [mode, setMode] = useState(hasHistory ? "archive" : "choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = async (kind) => {
    setBusy(true);
    setError(null);
    try {
      if (kind === "delete") await itemsApi.remove(item.id);
      else await itemsApi.archive(item.id);
      onDone(kind);
    } catch (err) {
      if (kind === "delete" && err.action === "archive") setMode("archive");
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Arquivar ou remover objeto"
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={
        <>
          <button type="button" className="button button--ink" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          {mode === "choose" ? (
            <button type="button" className="button button--danger" onClick={() => run("delete")} disabled={busy}>
              Excluir definitivamente
            </button>
          ) : null}
          <button type="button" className="button" onClick={() => run("archive")} disabled={busy}>
            {busy ? "Aguarde…" : "Arquivar"}
          </button>
        </>
      }
    >
      <FormError error={error} />
      <div className="modal__text">
        <p>
          <strong>{item.name}</strong> ({item.code})
        </p>
        {mode === "archive" ? (
          <p>
            Este objeto possui histórico de empréstimos e por isso só pode ser arquivado: ele sai das listas de
            empréstimo, mas o cartão e o histórico continuam consultáveis.
          </p>
        ) : (
          <p>
            Sem histórico de empréstimos: você pode excluí-lo definitivamente ou apenas arquivá-lo para consulta
            futura.
          </p>
        )}
      </div>
    </Modal>
  );
}

function UnarchiveItemModal({ item, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await itemsApi.unarchive(item.id);
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <ConfirmModal
      title="Desarquivar objeto?"
      confirmLabel="Confirmar e desarquivar"
      tone="default"
      onConfirm={confirm}
      onClose={onClose}
      busy={busy}
      error={error}
    >
      <p>
        <strong>{item.name}</strong> ({item.code}) volta ao acervo como <strong>Disponível</strong> e pode ser
        emprestado novamente.
      </p>
    </ConfirmModal>
  );
}

function RecoverModal({ item, refDate, onClose, onDone }) {
  const [conservation, setConservation] = useState("Bom");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const confirm = useConfirmStep();

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await itemsApi.recover(item.id, { conservation_state: conservation, description: description.trim() || null }, refDate);
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
      confirm.cancel();
    }
  };

  const submit = (event) => {
    event.preventDefault();
    confirm.ask();
  };

  return (
    <Modal
      as="form"
      onSubmit={submit}
      title="Registrar recuperação"
      description={`${item.name} volta a ficar Disponível em ${formatDate(refDate)}. O empréstimo original permanece Perdido no histórico (RN17).`}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter onClose={onClose} busy={busy} submitLabel="Registrar recuperação" />}
    >
      <FormError error={error} />
      <div className="field">
        <label className="field__label" htmlFor="recover-conservation">Estado de conservação atual</label>
        <select id="recover-conservation" className="select" value={conservation} onChange={(e) => setConservation(e.target.value)}>
          {CONSERVATION_STATES.map((c) => (
            <option key={c} value={c}>
              {c} · {CONSERVATION_STARS[c]} de 5
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field__label" htmlFor="recover-desc">
          Observação <span className="field__hint">(opcional)</span>
        </label>
        <textarea id="recover-desc" className="textarea" maxLength={1000} value={description}
          onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: encontrado na casa do Carlos." />
      </div>

      {confirm.open ? (
        <ConfirmModal
          title="Confirmar recuperação?"
          confirmLabel="Confirmar recuperação"
          tone="default"
          onConfirm={save}
          onClose={confirm.cancel}
          busy={busy}
        >
          <p>
            <strong>{item.name}</strong> volta a ficar <strong>Disponível</strong> em {formatDate(refDate)}, com
            conservação <strong>{conservation}</strong>. O empréstimo original continua registrado como Perdido.
          </p>
        </ConfirmModal>
      ) : null}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

export default function Inventory() {
  const { simulatedDate } = useSimulation();
  const { refresh: refreshReminders } = useReminders();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const debounced = useDebounced(search.trim());
  const [modal, setModal] = useState(null);
  const { notify } = useToast();

  const items = useAsync(
    (signal) => itemsApi.list({ status, category, search: debounced }, { signal }),
    [status, category, debounced],
  );
  const loans = useAsync((signal) => loansApi.list(simulatedDate, {}, { signal }), [simulatedDate]);

  // Cartão de biblioteca: saídas de cada objeto, da mais antiga para a mais recente.
  const loansByItem = useMemo(() => {
    const map = new Map();
    for (const loan of loans.data || []) {
      if (!map.has(loan.item.id)) map.set(loan.item.id, []);
      map.get(loan.item.id).push(loan);
    }
    for (const list of map.values()) list.sort((a, b) => a.loan_date.localeCompare(b.loan_date) || a.id - b.id);
    return map;
  }, [loans.data]);

  const close = () => setModal(null);
  const finish = (text, warning) => {
    setModal(null);
    notify(warning || text, warning ? "error" : "success");
    items.reload();
    loans.reload();
    refreshReminders();
  };

  const onAction = (type, item) => {
    if (type === "history") return navigate(`/historico?objeto=${item.id}`);
    // Toda alteração/exclusão passa por um modal de confirmação.
    setModal({ type, item });
  };

  const filtered = status || category || debounced;
  const list = items.data || [];

  return (
    <>
      <PageHeader
        title="Meu acervo"
        description="Cada objeto tem um cartão de biblioteca com todas as saídas: para quem, quando saiu e quando voltou."
      >
        <button type="button" className="button" onClick={() => setModal({ type: "new" })}>
          <Icon name="plus" size={16} />
          Novo objeto
        </button>
      </PageHeader>

      <div className="toolbar">
        <SearchField id="item-search" label="Buscar no acervo" value={search} onChange={setSearch}
          placeholder="Buscar por nome, código ou descrição" />
        <FilterSelect id="item-status" label="Situação" value={status} onChange={setStatus}>
          <option value="">Todas</option>
          {ITEM_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </FilterSelect>
        <FilterSelect id="item-category" label="Categoria" value={category} onChange={setCategory}>
          <option value="">Todas</option>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </FilterSelect>
        {items.data ? (
          <span className="toolbar__count" aria-live="polite">{plural(list.length, "objeto", "objetos")}</span>
        ) : null}
      </div>

      {loans.error ? (
        <p className="notice" role="alert" style={{ marginBottom: "var(--space-5)" }}>
          <Icon name="alert" size={16} />
          <span>Não foi possível carregar os cartões de empréstimo: {loans.error.message}</span>
        </p>
      ) : null}

      <ListState
        loading={items.loading && !items.data}
        skeleton="item"
        error={!items.data ? items.error : null}
        empty={items.data && list.length === 0}
        emptyTitle={filtered ? "Nenhum objeto encontrado" : "Seu acervo está vazio"}
        emptyText={filtered ? "Experimente outra busca ou filtro." : "Cadastre um objeto para começar a emprestar."}
        onRetry={items.reload}
      />

      {list.length > 0 ? (
        <div className="card-grid" aria-busy={items.loading || undefined}>
          {list.map((item) => (
            <ItemCard key={item.id} item={item} loans={loansByItem.get(item.id) || []} onAction={onAction} />
          ))}
        </div>
      ) : null}

      {modal?.type === "new" ? (
        <ItemFormModal onClose={close} onDone={(i, warn) => finish(`${i.name} cadastrado no acervo (${i.code}).`, warn)} />
      ) : null}
      {modal?.type === "edit" ? (
        <ItemFormModal item={modal.item} onClose={close} onDone={(i, warn) => finish(`${i.name} atualizado.`, warn)} />
      ) : null}
      {modal?.type === "remove" ? (
        <RemoveItemModal
          item={modal.item}
          hasHistory={(loansByItem.get(modal.item.id) || []).length > 0}
          onClose={close}
          onDone={(kind) => finish(kind === "delete" ? `${modal.item.name} excluído.` : `${modal.item.name} arquivado.`)}
        />
      ) : null}
      {modal?.type === "unarchive" ? (
        <UnarchiveItemModal item={modal.item} onClose={close}
          onDone={() => finish(`${modal.item.name} desarquivado e Disponível.`)} />
      ) : null}
      {modal?.type === "recover" ? (
        <RecoverModal item={modal.item} refDate={simulatedDate} onClose={close}
          onDone={() => finish(`${modal.item.name} recuperado e Disponível.`)} />
      ) : null}
    </>
  );
}
