import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon.jsx";
import "./Toast.css";

/**
 * Aviso fixo no topo, centralizado. Usa a Popover API (quando disponível) para
 * entrar na "top layer" do navegador e ficar acima até de <dialog> abertos;
 * fora dela, o z-index 9999 garante a sobreposição ao restante da página.
 * Fecha sozinho após `duration` ms (pausa enquanto o ponteiro/foco está nele).
 */
export default function Toast({ toast, onDismiss }) {
  const ref = useRef(null);
  const [paused, setPaused] = useState(false);
  const isError = toast.tone === "error";

  useEffect(() => {
    const el = ref.current;
    if (el && typeof el.showPopover === "function") {
      try {
        el.showPopover();
      } catch {
        /* já aberto ou sem suporte: segue com position: fixed */
      }
    }
    return () => {
      try {
        if (el?.matches?.(":popover-open")) el.hidePopover();
      } catch {
        /* ignore */
      }
    };
  }, []);

  // Tempo restante preservado entre pausas (acompanha a barra de progresso).
  const remaining = useRef(toast.duration);
  useEffect(() => {
    if (paused) return undefined;
    const startedAt = Date.now();
    const timer = window.setTimeout(onDismiss, remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
  }, [paused, onDismiss]);

  return createPortal(
    <div
      ref={ref}
      popover="manual"
      className={`toast${isError ? " toast--error" : ""}`}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon name={isError ? "alert" : "check"} size={18} className="toast__icon" />
      <span className="toast__text">{toast.text}</span>
      <button type="button" className="toast__close" onClick={onDismiss} aria-label="Fechar aviso">
        <Icon name="close" size={16} />
      </button>
      <span
        className="toast__timer"
        style={{ animationDuration: `${toast.duration}ms`, animationPlayState: paused ? "paused" : "running" }}
        aria-hidden="true"
      />
    </div>,
    document.body,
  );
}
