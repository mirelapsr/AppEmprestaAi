import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { FilterSelect, SearchField } from "../components/Toolbar.jsx";
import { formatDate, formatWeekday } from "../lib/dates.js";
import { plural } from "../lib/domain.js";
import { useAsync } from "../lib/useAsync.js";
import { contactsApi, historyApi, itemsApi } from "../services/api.js";
import { LedgerSkeleton } from "../components/Skeleton.jsx";
import "./History.css";

const EVENT_TYPES = [
  { value: "Empréstimo", icon: "arrowOut", tone: "loan" },
  { value: "Renovação", icon: "rewind", tone: "renew" },
  { value: "Devolução Parcial", icon: "archive", tone: "partial" },
  { value: "Devolução", icon: "check", tone: "return" },
  { value: "Perda", icon: "xCircle", tone: "lost" },
  { value: "Recuperação", icon: "rewind", tone: "recover" },
];
const EVENT_META = Object.fromEntries(EVENT_TYPES.map((e) => [e.value, e]));

const normalize = (s) => (s || "").toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");

function EventRow({ event }) {
  const meta = EVENT_META[event.event_type] || { icon: "info", tone: "loan" };
  return (
    <li className="ledger__row" data-tone={meta.tone}>
      <time className="ledger__date" dateTime={event.date}>
        <b>{formatDate(event.date)}</b>
        <span>{formatWeekday(event.date)}</span>
      </time>
      <span className="ledger__type">
        <Icon name={meta.icon} size={14} />
        {event.event_type}
      </span>
      <div className="ledger__body">
        <strong>{event.title}</strong>
        <p>{event.detail}</p>
        <p className="ledger__refs">
          <Link to={`/historico?objeto=${event.item_id}`}>
            {event.item_code} · {event.item_name}
          </Link>
          {event.contact_id ? (
            <>
              {" · "}
              <Link to={`/historico?amigo=${event.contact_id}`}>{event.contact_name}</Link>
            </>
          ) : null}
        </p>
      </div>
    </li>
  );
}

export default function History() {
  const [params, setParams] = useSearchParams();
  const itemId = params.get("objeto") || "";
  const contactId = params.get("amigo") || "";
  const order = params.get("ordem") === "asc" ? "asc" : "desc";
  const [types, setTypes] = useState(() => new Set(EVENT_TYPES.map((e) => e.value)));
  const [search, setSearch] = useState("");

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const items = useAsync((signal) => itemsApi.list({}, { signal }), []);
  const contacts = useAsync((signal) => contactsApi.list({}, { signal }), []);
  const history = useAsync(
    (signal) => historyApi.list({ item_id: itemId, contact_id: contactId, order }, { signal }),
    [itemId, contactId, order],
  );

  const events = useMemo(() => {
    const q = normalize(search.trim());
    return (history.data || []).filter(
      (e) =>
        types.has(e.event_type) &&
        (!q || normalize(`${e.title} ${e.detail} ${e.item_name} ${e.item_code} ${e.contact_name}`).includes(q)),
    );
  }, [history.data, types, search]);

  const counts = useMemo(() => {
    const map = {};
    for (const e of history.data || []) map[e.event_type] = (map[e.event_type] || 0) + 1;
    return map;
  }, [history.data]);

  const toggleType = (value) =>
    setTypes((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });

  const selectedItem = items.data?.find((i) => String(i.id) === itemId);
  const selectedContact = contacts.data?.find((c) => String(c.id) === contactId);
  const scope = [selectedItem?.name, selectedContact?.name].filter(Boolean).join(" com ");

  return (
    <>
      <PageHeader
        title="Histórico"
        description="Linha do tempo de empréstimos, renovações, devoluções parciais (saldo pendente), devoluções, perdas e recuperações."
      />

      <div className="toolbar">
        <FilterSelect id="history-item" label="Objeto" value={itemId} onChange={(v) => setParam("objeto", v)}>
          <option value="">Todos os objetos</option>
          {items.data?.map((i) => (
            <option key={i.id} value={i.id}>
              {i.code} · {i.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id="history-contact" label="Amigo" value={contactId} onChange={(v) => setParam("amigo", v)}>
          <option value="">Todos os amigos</option>
          {contacts.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.archived && !c.anonymized ? " (arquivado)" : ""}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id="history-order" label="Ordem" value={order} onChange={(v) => setParam("ordem", v === "asc" ? "asc" : "")}>
          <option value="desc">Mais recentes primeiro</option>
          <option value="asc">Mais antigos primeiro</option>
        </FilterSelect>
        <SearchField id="history-search" label="Buscar no histórico" value={search} onChange={setSearch}
          placeholder="Buscar nos registros" />
      </div>

      <fieldset className="type-filter">
        <legend className="visually-hidden">Tipos de registro</legend>
        {EVENT_TYPES.map((t) => (
          <label key={t.value} className="type-filter__option" data-tone={t.tone}>
            <input type="checkbox" checked={types.has(t.value)} onChange={() => toggleType(t.value)} />
            <span>
              <Icon name={t.icon} size={14} />
              {t.value}
              <small>{counts[t.value] || 0}</small>
            </span>
          </label>
        ))}
      </fieldset>

      {itemId || contactId ? (
        <p className="history-scope">
          Mostrando o histórico de <b>{scope || "…"}</b>.{" "}
          <button type="button" className="link-button" onClick={() => setParams({}, { replace: true })}>
            Ver histórico completo
          </button>
        </p>
      ) : null}

      {history.loading && !history.data ? <LedgerSkeleton /> : null}

      {history.error && !history.data ? (
        <div className="empty" role="alert">
          <span className="empty__title">Não foi possível carregar o histórico</span>
          {history.error.message}
        </div>
      ) : null}

      {history.data && events.length === 0 ? (
        <div className="empty">
          <span className="empty__title">Nenhuma movimentação encontrada</span>
          {history.data.length ? "Ajuste os tipos ou a busca." : "Os registros aparecem aqui a partir do primeiro empréstimo."}
        </div>
      ) : null}

      {events.length > 0 ? (
        <section className="ledger" aria-label="Linha do tempo" aria-busy={history.loading || undefined}>
          <p className="ledger__count" aria-live="polite">
            {plural(events.length, "registro", "registros")}
          </p>
          <ol className="ledger__list">
            {events.map((e, i) => (
              <EventRow key={`${e.event_type}-${e.loan_id}-${e.date}-${i}`} event={e} />
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
