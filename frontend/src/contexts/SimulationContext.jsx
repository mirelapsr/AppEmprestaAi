import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { addDays, diffDays, isIsoDate, todayInSaoPaulo } from "../lib/dates.js";
import { configApi } from "../services/api.js";

// Data Simulada: data de referência usada pela API (parâmetro `simulated_date`)
// para avaliar atrasos (RN08), lembretes (RN09) e prazos. Começa em "hoje"
// no fuso America/Sao_Paulo e fica salva apenas nesta aba do navegador.
// Simular o futuro só existe no modo de demonstração da API (GET /config →
// demo_mode); fora dele a API recusa datas futuras e a simulação é desligada.
// Datas passadas de empréstimo, devolução e perda valem sempre (formulários).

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
  // Otimista até a API responder: o desenvolvimento local roda com DEMO_MODE=true.
  const [demoMode, setDemoMode] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    configApi
      .get({ signal: controller.signal })
      .then((config) => {
        if (config?.demo_mode === false) {
          setDemoMode(false);
          setOverride(null);
          writeStored(null);
        }
      })
      .catch(() => {
        /* API fora do ar: mantém o padrão; as telas já exibem o erro de conexão */
      });
    return () => controller.abort();
  }, []);

  // Acompanha a virada do dia em Brasília com a aba aberta.
  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayInSaoPaulo()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const simulatedDate = override ?? today;

  const setSimulatedDate = useCallback(
    (value) => {
      if (!demoMode || !isIsoDate(value)) return;
      const next = value === today ? null : value;
      setOverride(next);
      writeStored(next);
    },
    [today, demoMode],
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
      demoMode,
      simulatedDate,
      isSimulated: simulatedDate !== today,
      offsetDays: diffDays(today, simulatedDate),
      setSimulatedDate,
      advance,
      resetToToday,
    }),
    [today, demoMode, simulatedDate, setSimulatedDate, advance, resetToToday],
  );

  return <SimulationContext.Provider value={value}>{children}</SimulationContext.Provider>;
}

export function useSimulation() {
  const context = useContext(SimulationContext);
  if (!context) throw new Error("useSimulation deve ser usado dentro de <SimulationProvider>.");
  return context;
}
