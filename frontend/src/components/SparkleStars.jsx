// Estrela de 4 pontas (sparkle). Ativa: preenchida com --ink; inativa: só contorno fino.
const SPARKLE_PATH =
  "M12 1.5C12.9 8.2 15.8 11.1 22.5 12C15.8 12.9 12.9 15.8 12 22.5C11.1 15.8 8.2 12.9 1.5 12C8.2 11.1 11.1 8.2 12 1.5Z";

/**
 * Linha de estrelas sparkle.
 * - Conservação no Acervo: max=5 (Inutilizado 1 … Novo 5).
 * - Amizade nos Contatos: max=4.
 * @param {{ value: number, max?: number, label: string, size?: number }} props
 *   `label` descreve o significado (ex.: "Conservação: Bom") e é lido por leitores de tela.
 */
export default function SparkleStars({ value, max = 5, label, size = 17, className = "" }) {
  const filled = Math.max(0, Math.min(max, Math.round(value || 0)));
  const text = `${label}: ${filled} de ${max}`;
  return (
    <span className={`sparkles ${className}`.trim()} role="img" aria-label={text} title={text}>
      {Array.from({ length: max }, (_, i) => (
        <svg
          key={i}
          className={`sparkle${i < filled ? " sparkle--on" : ""}`}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path d={SPARKLE_PATH} />
        </svg>
      ))}
    </span>
  );
}
