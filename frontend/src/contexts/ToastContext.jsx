import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import Toast from "../components/Toast.jsx";

const ToastContext = createContext(null);

const DURATION = { success: 4500, error: 8000 };

/**
 * Aviso único, centralizado no topo da tela e acima de tudo.
 * Uso: const { notify } = useToast(); notify("Objeto salvo."); notify(msg, "error");
 */
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null); // { id, text, tone, duration }
  const seq = useRef(0);

  const dismiss = useCallback(() => setToast(null), []);

  const notify = useCallback((text, tone = "success") => {
    if (!text) return;
    seq.current += 1;
    setToast({ id: seq.current, text, tone, duration: DURATION[tone] ?? DURATION.success });
  }, []);

  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? <Toast key={toast.id} toast={toast} onDismiss={dismiss} /> : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast deve ser usado dentro de <ToastProvider>.");
  return ctx;
}
