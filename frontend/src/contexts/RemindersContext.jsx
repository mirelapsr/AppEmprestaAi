import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { remindersApi } from "../services/api.js";
import { useAuth } from "./AuthContext.jsx";
import { useSimulation } from "./SimulationContext.jsx";

// Lembretes (RN09) da data simulada, compartilhados entre a barra do shell e a
// aba Lembretes. Recarrega sempre que a data de referência muda.

const RemindersContext = createContext(null);

export function RemindersProvider({ children }) {
  const { patchUser } = useAuth();
  const { simulatedDate } = useSimulation();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    remindersApi
      .get(simulatedDate, { signal: controller.signal })
      .then((result) => {
        setData(result);
        setError(null);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") setError(err);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [simulatedDate, version]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const setEnabled = useCallback(
    async (enabled) => {
      await remindersApi.setEnabled(enabled);
      patchUser({ reminders_enabled: enabled });
      refresh();
    },
    [patchUser, refresh],
  );

  const value = useMemo(
    () => ({ data, error, loading, refresh, setEnabled }),
    [data, error, loading, refresh, setEnabled],
  );

  return <RemindersContext.Provider value={value}>{children}</RemindersContext.Provider>;
}

export function useReminders() {
  const context = useContext(RemindersContext);
  if (!context) throw new Error("useReminders deve ser usado dentro de <RemindersProvider>.");
  return context;
}
