// Datas de negócio no calendário oficial America/Sao_Paulo (RN06/RN08).
// Representadas como texto ISO "AAAA-MM-DD" — o mesmo formato da API —
// e calculadas em UTC puro para não sofrer com o fuso do navegador.

export const BUSINESS_TIME_ZONE = "America/Sao_Paulo";

const isoFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Hoje em Brasília, independentemente do fuso do aparelho. */
export function todayInSaoPaulo(now = new Date()) {
  return isoFormatter.format(now);
}

export function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Diferença em dias corridos (b − a). */
export function diffDays(a, b) {
  const ms = new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** "2026-11-30" → "30/11/2026" */
export function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

const weekdayFormatter = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });

/** "2026-11-30" → "seg." */
export function formatWeekday(iso) {
  return weekdayFormatter.format(new Date(`${iso}T00:00:00Z`));
}

/** "09:00:00" → "09:00" */
export function formatTime(value) {
  return value ? value.slice(0, 5) : "";
}
