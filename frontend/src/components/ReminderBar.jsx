import { useState } from "react";
import { Link } from "react-router-dom";
import { useReminders } from "../contexts/RemindersContext.jsx";
import { formatDate, formatTime } from "../lib/dates.js";
import Icon from "./Icon.jsx";
import "./Skeleton.css";

const MAX_VISIBLE = 3;

/** Lembretes do dia simulado (RN09), logo abaixo do cabeçalho. */
export default function ReminderBar() {
  const { data, error, loading, setEnabled } = useReminders();
  const [enabling, setEnabling] = useState(false);
  const [enableError, setEnableError] = useState(null);

  if (loading && !data) {
    return <div className="reminder-bar reminder-bar--placeholder skeleton" aria-hidden="true" />;
  }

  if (error && !data) {
    return (
      <p className="reminder-bar reminder-bar--quiet" role="status">
        <Icon name="alert" size={16} />
        Não foi possível carregar os lembretes agora.
      </p>
    );
  }

  if (!data) return null;

  // Edge case RN09: lembretes desativados → orientar a reativar.
  if (!data.reminders_enabled) {
    const enable = async () => {
      setEnabling(true);
      setEnableError(null);
      try {
        await setEnabled(true);
      } catch (err) {
        setEnableError(err.message);
      } finally {
        setEnabling(false);
      }
    };
    return (
      <div className="reminder-bar reminder-bar--off" role="status">
        <Icon name="bell" size={18} />
        <p>
          <strong>Lembretes desativados.</strong> Os prazos continuam sinalizados na lista de empréstimos.
          {enableError ? <span className="field__error"> {enableError}</span> : null}
        </p>
        <button type="button" className="button button--secondary button--small" onClick={enable} disabled={enabling}>
          {enabling ? "Reativando…" : "Reativar lembretes"}
        </button>
      </div>
    );
  }

  const { today, upcoming, reference_date: day } = data;

  if (today.length === 0) {
    return (
      <p className="reminder-bar reminder-bar--quiet" role="status">
        <Icon name="bell" size={16} />
        Nenhum lembrete para {formatDate(day)}.
        {upcoming.length > 0 ? (
          <Link to="/lembretes">
            {upcoming.length} {upcoming.length === 1 ? "previsto" : "previstos"} nos próximos 7 dias
          </Link>
        ) : null}
      </p>
    );
  }

  const visible = today.slice(0, MAX_VISIBLE);
  const hidden = today.length - visible.length;
  const urgent = today.some((r) => r.reminder_type === "Atraso");

  return (
    <section className={`reminder-bar${urgent ? " reminder-bar--urgent" : ""}`} aria-label="Lembretes de hoje">
      <div className="reminder-bar__head">
        <Icon name="bell" size={18} />
        <strong>
          {today.length} {today.length === 1 ? "lembrete" : "lembretes"} para {formatDate(day)}
        </strong>
      </div>
      <ul className="reminder-bar__list">
        {visible.map((r) => (
          <li key={`${r.loan_id}-${r.reminder_type}`}>
            <span className="reminder-bar__time">{formatTime(r.time)}</span>
            <span className="reminder-bar__title">{r.title}</span>
            <span className="reminder-bar__who">
              {r.item_name} · {r.contact_name}
            </span>
          </li>
        ))}
      </ul>
      <Link className="reminder-bar__more" to="/lembretes">
        {hidden > 0 ? `Ver todos (+${hidden})` : "Ver lembretes"}
        <Icon name="arrowRight" size={15} />
      </Link>
    </section>
  );
}
