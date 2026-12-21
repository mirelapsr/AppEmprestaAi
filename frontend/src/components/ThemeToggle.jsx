import { useTheme } from "../lib/theme.js";
import Icon from "./Icon.jsx";

/** Alterna entre o tema claro (padrão) e o escuro. */
export default function ThemeToggle({ className = "" }) {
  const { theme, toggle } = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      className={`button button--ghost button--small theme-toggle ${className}`.trim()}
      onClick={toggle}
      aria-pressed={dark}
      title={dark ? "Voltar ao tema claro" : "Usar tema escuro"}
    >
      <Icon name={dark ? "sun" : "moon"} size={15} />
      <span className="theme-toggle__label">Tema escuro</span>
    </button>
  );
}
