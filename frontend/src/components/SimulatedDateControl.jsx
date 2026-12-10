import { useId } from "react";
import { useSimulation } from "../contexts/SimulationContext.jsx";
import { formatDate, formatWeekday } from "../lib/dates.js";
import Icon from "./Icon.jsx";

/** Carimbo da data de referência + ações de avanço (RN06/RN08: fuso de Brasília). */
export default function SimulatedDateControl() {
  const { demoMode, simulatedDate, isSimulated, offsetDays, advance, setSimulatedDate, resetToToday } =
    useSimulation();
  const inputId = useId();
  const offsetLabel = offsetDays > 0 ? `+${offsetDays}` : `${offsetDays}`;

  return (
    <section className="date-control" aria-label={demoMode ? "Data simulada" : "Data de hoje"}>
      <div className="date-stamp" data-simulated={isSimulated}>
        <span className="date-stamp__label">{isSimulated ? "Data simulada" : "Hoje"}</span>
        {/* key: o carimbo é "pressionado" de novo a cada mudança de data */}
        <strong key={simulatedDate} className="date-stamp__value" aria-live="polite">
          {formatDate(simulatedDate)}
        </strong>
        <span className="date-stamp__meta">
          {formatWeekday(simulatedDate)}
          {isSimulated ? ` · ${offsetLabel} dia${Math.abs(offsetDays) === 1 ? "" : "s"}` : " · Brasília"}
        </span>
      </div>

      {/* Fora do modo demo a API só aceita a data de hoje: sem ações de simulação. */}
      {demoMode && (
        <div className="date-control__actions">
          <button type="button" className="button button--ink button--small" onClick={() => advance(1)}>
            +1 dia
          </button>
          <button type="button" className="button button--ink button--small" onClick={() => advance(7)}>
            +7 dias
          </button>
          <label className="visually-hidden" htmlFor={inputId}>
            Escolher data simulada
          </label>
          <input
            id={inputId}
            type="date"
            className="input input--date"
            value={simulatedDate}
            onChange={(event) => setSimulatedDate(event.target.value)}
          />
          <button
            type="button"
            className="button button--ghost button--small"
            onClick={resetToToday}
            disabled={!isSimulated}
          >
            <Icon name="rewind" size={15} />
            Voltar para hoje
          </button>
        </div>
      )}
    </section>
  );
}
