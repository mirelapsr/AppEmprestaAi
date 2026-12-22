// Skeletons de carregamento. Cada esqueleto reaproveita as classes reais do
// componente que substitui (.ficha, .ficha-cols, .ledger__row, .reminder-box…),
// então ocupa a mesma largura e quase a mesma altura do conteúdo carregado
// (sem layout shift) e herda a mesma responsividade. Só as barras de texto,
// selos e botões viram blocos com brilho suave (.skeleton).
// Todos são decorativos (aria-hidden); quem os usa anuncia o carregamento.
import "./Skeleton.css";

/** Bloco básico com brilho. `w`/`h` aceitam qualquer medida CSS. */
export function Skeleton({ w, h, className = "", style }) {
  return (
    <span
      className={`skeleton ${className}`.trim()}
      style={{ width: w, height: h, ...style }}
      aria-hidden="true"
    />
  );
}

/* --- Fichas (Empréstimos, Acervo) ---------------------------------------- */

function SkeletonColumn({ rows }) {
  return (
    <div className="ficha-col">
      <div className="ficha-label">
        <Skeleton w="60%" h="0.8em" />
      </div>
      <ul className="ficha-lines" role="presentation">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i}>{i === 0 ? <Skeleton w="80%" h="0.8em" /> : null}</li>
        ))}
      </ul>
    </div>
  );
}

function SkeletonActions({ count }) {
  return (
    <div className="ficha-actions">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="skeleton--button" />
      ))}
    </div>
  );
}

/**
 * Ficha com foto: cabeçalho (número, título, selo de status) + foto clipada,
 * colunas pautadas e botões. `lines` = linhas por coluna (Acervo usa 4,
 * Empréstimos 1), igual às fichas reais.
 */
function PhotoFichaSkeleton({ lines, actions, meta }) {
  return (
    <div className="ficha ficha--skeleton" aria-hidden="true">
      <div className="ficha-head">
        <div className="ficha-titles">
          <Skeleton w="45%" h="0.75em" />
          <Skeleton w="85%" h="1.3rem" className="skeleton--title" />
          <Skeleton w="55%" h="0.8em" className="skeleton--line" />
          <div className="ficha-status">
            <Skeleton w="96px" h="26px" />
          </div>
        </div>
        <div className="clipped-photo clipped-photo--empty skeleton-photo">
          <span className="clipped-photo__frame">
            <Skeleton w="100%" h="100%" />
          </span>
        </div>
      </div>

      <div className="ficha-cols" style={{ "--ficha-rows": 1 + lines }}>
        <SkeletonColumn rows={lines} />
        <SkeletonColumn rows={lines} />
        <SkeletonColumn rows={lines} />
      </div>
      {meta ? <Skeleton w="70%" h="0.8em" className="skeleton--line" /> : null}

      <SkeletonActions count={actions} />
    </div>
  );
}

/* --- Ficha de contato ---------------------------------------------------- */

function ContactFichaSkeleton() {
  return (
    <div className="ficha contact-card ficha--skeleton" aria-hidden="true">
      <div className="contact-card__head">
        <Skeleton w="40%" h="0.75em" />
      </div>
      <div className="contact-card__identity">
        <Skeleton w="70%" h="1.3rem" />
        <div className="contact-card__friendship">
          <Skeleton w="72px" h="14px" />
          <Skeleton w="30%" h="0.8em" />
        </div>
      </div>
      <dl className="contact-card__data">
        {["45%", "70%", "60%"].map((w, i) => (
          <div key={i}>
            <dt>
              <Skeleton w="70%" h="0.8em" />
            </dt>
            <dd>
              <Skeleton w={w} h="0.8em" />
            </dd>
          </div>
        ))}
      </dl>
      <SkeletonActions count={4} />
    </div>
  );
}

const FICHA_VARIANTS = {
  loan: () => <PhotoFichaSkeleton lines={1} actions={4} meta />,
  item: () => <PhotoFichaSkeleton lines={4} actions={4} />,
  contact: () => <ContactFichaSkeleton />,
};

/** Grade de fichas carregando, na mesma .card-grid da página. */
export function CardGridSkeleton({ variant = "item", count = 6 }) {
  const Ficha = FICHA_VARIANTS[variant] || FICHA_VARIANTS.item;
  return (
    <div className="card-grid" aria-busy="true" role="status" aria-label="Carregando fichas">
      {Array.from({ length: count }, (_, i) => (
        <Ficha key={i} />
      ))}
    </div>
  );
}

/* --- Histórico (livro-razão) --------------------------------------------- */

export function LedgerSkeleton({ rows = 6 }) {
  return (
    <section className="ledger" aria-busy="true" role="status" aria-label="Carregando histórico">
      <div className="ledger__count">
        <Skeleton w="96px" h="0.8em" />
      </div>
      <ol className="ledger__list" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="ledger__row">
            <span className="ledger__date">
              <Skeleton w="80px" h="0.85em" />
              <Skeleton w="48px" h="0.7em" className="skeleton--line" />
            </span>
            <span className="ledger__type ledger__type--skeleton">
              <Skeleton w="88px" h="0.8em" />
            </span>
            <span className="ledger__body skeleton-stack">
              <Skeleton w="55%" h="0.9em" />
              <Skeleton w="85%" h="0.8em" />
              <Skeleton w="40%" h="0.8em" />
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* --- Lembretes ------------------------------------------------------------ */

function ReminderBoxSkeleton({ rows }) {
  return (
    <div className="reminder-box">
      <h2>
        <Skeleton w="45%" h="1.1rem" />
      </h2>
      <ul className="reminder-list">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i}>
            <span className="reminder-list__when">
              <Skeleton w="56px" h="0.85em" />
            </span>
            <span className="reminder-list__body skeleton-stack">
              <Skeleton w="70%" h="0.9em" />
              <Skeleton w="90%" h="0.8em" />
            </span>
            <Skeleton w="72px" h="24px" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RemindersSkeleton() {
  return (
    <div className="reminders-grid" aria-busy="true" role="status" aria-label="Carregando lembretes">
      <ReminderBoxSkeleton rows={2} />
      <ReminderBoxSkeleton rows={3} />
    </div>
  );
}

/* --- Shell inteiro (conferindo a sessão / cold start da API) -------------- */

export function ShellSkeleton() {
  return (
    <div className="shell" role="status" aria-busy="true">
      <span className="visually-hidden">Conferindo sua sessão…</span>
      <div className="topline" aria-hidden="true">
        <div className="brand">
          <Skeleton w="46px" h="46px" />
          <span className="brand__text skeleton-stack">
            <Skeleton w="180px" h="1.6rem" />
            <Skeleton w="140px" h="0.8em" className="brand__tagline" />
          </span>
        </div>
        <Skeleton w="120px" h="34px" className="skeleton-account" />
      </div>
      <div className="reminder-bar reminder-bar--placeholder skeleton" aria-hidden="true" />
      <div className="tabs" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="skeleton-tab" />
        ))}
      </div>
      <div className="content" aria-hidden="true">
        <div className="section-head">
          <div className="skeleton-stack">
            <Skeleton w="220px" h="1.8rem" />
            <Skeleton w="min(420px, 80vw)" h="0.8em" />
          </div>
        </div>
        <CardGridSkeleton variant="loan" count={3} />
      </div>
    </div>
  );
}
