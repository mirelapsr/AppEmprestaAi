import Icon from "./Icon.jsx";
import { CardGridSkeleton } from "./Skeleton.jsx";

/** Campo de busca com ícone e rótulo acessível. */
export function SearchField({ id, label, value, onChange, placeholder }) {
  return (
    <div className="toolbar__search">
      <label htmlFor={id} className="visually-hidden">
        {label}
      </label>
      <Icon name="search" size={17} className="toolbar__search-icon" />
      <input
        id={id}
        type="search"
        className="input"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
      />
    </div>
  );
}

/** Filtro de situação em segmentos (rádios nativos: setas do teclado funcionam). */
export function SegmentedFilter({ name, legend, options, value, onChange }) {
  return (
    <fieldset className="segmented">
      <legend className="visually-hidden">{legend}</legend>
      {options.map((opt) => {
        const optValue = typeof opt === "string" ? opt : opt.value;
        const optLabel = typeof opt === "string" ? opt : opt.label;
        return (
          <label key={optValue} className="segmented__option">
            <input
              type="radio"
              name={name}
              value={optValue}
              checked={value === optValue}
              onChange={() => onChange(optValue)}
            />
            <span>{optLabel}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** Select de filtro com rótulo visível curto. */
export function FilterSelect({ id, label, value, onChange, children }) {
  return (
    <div className="toolbar__select">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </div>
  );
}

/** Carregando / erro / vazio para as grades de fichas. Retorna null quando há conteúdo. */
export function ListState({ loading, skeleton = "item", error, empty, emptyTitle, emptyText, onRetry }) {
  if (loading) return <CardGridSkeleton variant={skeleton} />;
  if (error) {
    return (
      <div className="empty" role="alert">
        <span className="empty__title">Não foi possível carregar</span>
        {error.message}
        {onRetry ? (
          <div className="empty__actions">
            <button type="button" className="button button--ink button--small" onClick={onRetry}>
              Tentar novamente
            </button>
          </div>
        ) : null}
      </div>
    );
  }
  if (empty) {
    return (
      <div className="empty">
        <span className="empty__title">{emptyTitle}</span>
        {emptyText}
      </div>
    );
  }
  return null;
}
