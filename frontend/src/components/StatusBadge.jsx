import Icon from "./Icon.jsx";

// Cor nunca é o único sinal: toda etiqueta tem ícone + texto.
// Contrastes (WCAG AA): tinta/blush 8.4:1 · creme/rosewood 6.5:1 ·
// tinta/creme 11.7:1 · creme/rosewood-escuro 10.4:1.
const VARIANTS = {
  // Empréstimos
  Ativo: { cls: "status--active", icon: "clock" },
  Atrasado: { cls: "status--late", icon: "alert" },
  Encerrado: { cls: "status--closed", icon: "check" },
  Perdido: { cls: "status--lost", icon: "xCircle" },
  // Objetos
  Disponível: { cls: "status--closed", icon: "check" },
  Emprestado: { cls: "status--active", icon: "arrowOut" },
  Arquivado: { cls: "status--archived", icon: "archive" },
};

function lateLabel(days) {
  if (!days || days < 1) return "Atrasado";
  return `Atrasado há ${days} ${days === 1 ? "dia" : "dias"}`;
}

/**
 * Etiqueta reta de situação.
 * @param {{ status: string, daysOverdue?: number, label?: string }} props
 */
export default function StatusBadge({ status, daysOverdue = 0, label, className = "" }) {
  const variant = VARIANTS[status] || { cls: "status--closed", icon: "info" };
  const text = label ?? (status === "Atrasado" ? lateLabel(daysOverdue) : status);
  return (
    <span className={`status ${variant.cls} ${className}`.trim()}>
      <Icon name={variant.icon} size={14} />
      {text}
    </span>
  );
}
