import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { addDays, diffDays, isIsoDate, todayInSaoPaulo } from "../lib/dates.js";

// Data Simulada: data de referência usada pela API (parâmetro `simulated_date`)
// para avaliar atrasos (RN08), lembretes (RN09) e prazos. Começa em "hoje"
// no fuso America/Sao_Paulo e fica salva apenas nesta aba do navegador.

const STORAGE_KEY = "emprestaai.simulatedDate";
const SimulationContext = createContext(null);

function readStored() {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY);
    return isIsoDate(value) ? value : null;
  } catch {
    return null;
  }
}

function writeStored(value) {
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, value);
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* sem persistência: a simulação vale até recarregar */
  }
}

export function SimulationProvider({ children }) {
  const [today, setToday] = useState(() => todayInSaoPaulo());
  // null = acompanhando o dia real; uma data = simulação ativa.
  const [override, setOverride] = useState(() => readStored());

  // Acompanha a virada do dia em Brasília com a aba aberta.
  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayInSaoPaulo()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const simulatedDate = override ?? today;

  const setSimulatedDate = useCallback(
    (value) => {
      if (!isIsoDate(value)) return;
      const next = value === today ? null : value;
      setOverride(next);
      writeStored(next);
    },
    [today],
  );

  const advance = useCallback(
    (days) => setSimulatedDate(addDays(simulatedDate, days)),
    [simulatedDate, setSimulatedDate],
  );

  const resetToToday = useCallback(() => {
    setOverride(null);
    writeStored(null);
  }, []);

  const value = useMemo(
    () => ({
      today,
      simulatedDate,
      isSimulated: simulatedDate !== today,
      offsetDays: diffDays(today, simulatedDate),
      setSimulatedDate,
      advance,
      resetToToday,
    }),
    [today, simulatedDate, setSimulatedDate, advance, resetToToday],
  );

  return <SimulationContext.Provider value={value}>{children}</SimulationContext.Provider>;
}

export function useSimulation() {
  const context = useContext(SimulationContext);
  if (!context) throw new Error("useSimulation deve ser usado dentro de <SimulationProvider>.");
  return context;
}
