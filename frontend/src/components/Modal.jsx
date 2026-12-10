import { useEffect, useId, useRef, useState } from "react";
import Icon from "./Icon.jsx";

/**
 * Diálogo modal nativo (<dialog>): prende o foco, fecha com Esc e devolve o
 * foco ao elemento que o abriu. Renderize-o apenas quando estiver aberto.
 */
export default function Modal({ title, description, onClose, children, footer, size = "md", busy = false, as = "div", onSubmit }) {
  const ref = useRef(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  const handleCancel = (event) => {
    event.preventDefault();
    // Modais aninhados (confirmação sobre um formulário): o Esc fecha só o de cima.
    event.stopPropagation();
    if (!busy) onClose();
  };

  // Clique fora da caixa (no ::backdrop) fecha.
  const handleMouseDown = (event) => {
    if (event.target === ref.current && !busy) onClose();
  };

  const Box = as === "form" ? "form" : "div";

  return (
    <dialog
      ref={ref}
      className={`modal modal--${size}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={handleCancel}
      onMouseDown={handleMouseDown}
    >
      <Box className="modal__box" onSubmit={onSubmit} noValidate={as === "form" ? true : undefined}>
        <header className="modal__head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? (
              <p id={descId} className="modal__desc">
                {description}
              </p>
            ) : null}
          </div>
          <button type="button" className="modal__close" onClick={onClose} disabled={busy} aria-label="Fechar">
            <Icon name="close" size={20} />
          </button>
        </header>
        <div className="modal__body">{children}</div>
        {footer ? <footer className="modal__actions">{footer}</footer> : null}
      </Box>
    </dialog>
  );
}

/** Rodapé padrão de formulário em modal. */
export function ModalFooter({ onClose, busy, submitLabel, tone }) {
  return (
    <>
      <button type="button" className="button button--ink" onClick={onClose} disabled={busy}>
        Cancelar
      </button>
      <button type="submit" className={`button${tone === "danger" ? " button--danger" : ""}`} disabled={busy}>
        {busy ? "Salvando…" : submitLabel}
      </button>
    </>
  );
}

/** Erro de formulário no topo do modal. */
export function FormError({ error }) {
  if (!error) return null;
  return (
    <p className="notice modal__error" role="alert">
      <Icon name="alert" size={16} />
      <span>{error}</span>
    </p>
  );
}

/**
 * Etapa de confirmação para edições: o formulário valida, abre a confirmação
 * e só então a requisição (PUT/PATCH) é enviada.
 *   const confirm = useConfirmStep();
 *   onSubmit → if (valid) confirm.ask();
 *   {confirm.open ? <ConfirmModal … onClose={confirm.cancel} onConfirm={save} /> : null}
 */
export function useConfirmStep() {
  const [open, setOpen] = useState(false);
  return { open, ask: () => setOpen(true), cancel: () => setOpen(false) };
}

/** Lista "campo: antes → depois" para explicar uma edição na confirmação. */
export function ChangeList({ changes }) {
  if (!changes.length) return <p>Nenhum campo foi alterado; os dados serão salvos como estão.</p>;
  return (
    <ul className="change-list">
      {changes.map((c) => (
        <li key={c.label}>
          <span className="change-list__label">{c.label}</span>
          <span className="change-list__values">
            <s>{c.before || "—"}</s> <span aria-hidden="true">→</span>
            <span className="visually-hidden">passa a ser</span> <b>{c.after || "—"}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Compara dois objetos campo a campo: [{ key, label, format? }]. */
export function diffFields(fields, before, after) {
  return fields
    .map(({ key, label, format = (v) => (v == null || v === "" ? "" : String(v)) }) => ({
      label,
      before: format(before[key]),
      after: format(after[key]),
    }))
    .filter((c) => c.before !== c.after);
}

/** Confirmação simples com mensagem de erro opcional. */
export function ConfirmModal({ title, children, confirmLabel, onConfirm, onClose, busy, error, tone = "danger" }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={
        <>
          <button type="button" className="button button--ink" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            type="button"
            className={`button${tone === "danger" ? " button--danger" : ""}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Aguarde…" : confirmLabel}
          </button>
        </>
      }
    >
      <FormError error={error} />
      <div className="modal__text">{children}</div>
    </Modal>
  );
}
