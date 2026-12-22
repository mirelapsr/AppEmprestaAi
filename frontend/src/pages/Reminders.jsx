import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { useReminders } from "../contexts/RemindersContext.jsx";
import { formatDate, formatTime, formatWeekday } from "../lib/dates.js";
import { RemindersSkeleton } from "../components/Skeleton.jsx";
import "./Reminders.css";

const TYPES = {
  Prevencao: { label: "Prevenção", icon: "bell", cls: "status--closed", rule: "véspera do vencimento, 09:00" },
  Vencimento: { label: "Vencimento", icon: "clock", cls: "status--active", rule: "dia do vencimento, 09:00" },
  Atraso: { label: "Atraso", icon: "alert", cls: "status--late", rule: "diário às 10:00, do 1º ao 7º dia" },
};

function TypeBadge({ reminder }) {
  const type = TYPES[reminder.reminder_type];
  return (
    <span className={`status ${type.cls}`}>
      <Icon name={type.icon} size={14} />
      {type.label}
      {reminder.reminder_type === "Atraso" && reminder.overdue_day ? ` · ${reminder.overdue_day}º dia` : ""}
    </span>
  );
}

function ReminderList({ rows, showDate, emptyText }) {
  if (!rows.length) return <p className="reminder-list__empty">{emptyText}</p>;
  return (
    <ul className="reminder-list">
      {rows.map((r) => (
        <li key={`${r.date}-${r.loan_id}-${r.reminder_type}`} data-type={r.reminder_type}>
          <span className="reminder-list__when">
            {showDate ? (
              <span>
                {formatWeekday(r.date)} {formatDate(r.date).slice(0, 5)}
              </span>
            ) : null}
            <b>{formatTime(r.time)}</b>
          </span>
          <span className="reminder-list__body">
            <strong>{r.title}</strong>
            <span>
              {r.item_name} · {r.contact_name} · prazo {formatDate(r.due_date)}
            </span>
          </span>
          <TypeBadge reminder={r} />
        </li>
      ))}
    </ul>
  );
}

export default function Reminders() {
  const { data, error, loading, setEnabled } = useReminders();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const enabled = Boolean(data?.reminders_enabled);

  const toggle = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await setEnabled(!enabled);
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Lembretes"
        description="Calculados para a data simulada. Lembretes não alteram a situação dos empréstimos."
      >
        {data ? (
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            className="switch"
            onClick={toggle}
            disabled={saving}
          >
            <span className="switch__track" aria-hidden="true">
              <span className="switch__thumb" />
            </span>
            <span className="switch__label">
              Notificações do Dono: <b>{saving ? "salvando…" : enabled ? "ativadas" : "desativadas"}</b>
            </span>
          </button>
        ) : null}
      </PageHeader>

      <ul className="reminder-rules" aria-label="Quando os lembretes acontecem">
        {Object.entries(TYPES).map(([key, t]) => (
          <li key={key}>
            <Icon name={t.icon} size={16} />
            <span>
              <b>{t.label}</b> — {t.rule}
            </span>
          </li>
        ))}
      </ul>

      {saveError ? (
        <p className="notice" role="alert" style={{ marginBottom: "var(--space-5)" }}>
          <Icon name="alert" size={16} />
          <span>{saveError}</span>
        </p>
      ) : null}

      {loading && !data ? <RemindersSkeleton /> : null}

      {error && !data ? (
        <div className="empty" role="alert">
          <span className="empty__title">Não foi possível carregar os lembretes</span>
          {error.message}
        </div>
      ) : null}

      {data && !enabled ? (
        <div className="empty">
          <span className="empty__title">Lembretes desativados</span>
          {data.notice || "Ative as notificações para voltar a receber os lembretes."} Os prazos continuam sinalizados
          em <Link to="/emprestimos">Empréstimos</Link>.
        </div>
      ) : null}

      {enabled ? (
        <div className="reminders-grid">
          <section className="reminder-box" aria-labelledby="reminders-today">
            <h2 id="reminders-today">Para {formatDate(data.reference_date)}</h2>
            <ReminderList rows={data.today} emptyText="Nenhum lembrete para esta data." />
          </section>
          <section className="reminder-box" aria-labelledby="reminders-week">
            <h2 id="reminders-week">Próximos 7 dias</h2>
            <ReminderList rows={data.upcoming} showDate emptyText="Nenhum lembrete previsto na semana." />
          </section>
        </div>
      ) : null}
    </>
  );
}
