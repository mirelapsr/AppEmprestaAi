import { useCallback, useState } from "react";

// Tema da interface: "light" (padrão) ou "dark", escolhido pela pessoa no
// botão do cabeçalho e salvo neste navegador. A preferência do sistema
// operacional (prefers-color-scheme) é ignorada de propósito: o site abre
// sempre claro até alguém escolher o escuro. O index.html aplica o tema salvo
// antes da primeira pintura; aqui só lemos e alteramos.

const STORAGE_KEY = "emprestaai.theme";
const THEME_COLORS = { light: "#FFF7E6", dark: "#1E1615" };

export function currentTheme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === "dark") root.dataset.theme = "dark";
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[theme]);
  try {
    if (theme === "dark") localStorage.setItem(STORAGE_KEY, "dark");
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* sem persistência: o tema vale até recarregar */
  }
}

export function useTheme() {
  const [theme, setTheme] = useState(currentTheme);
  const toggle = useCallback(() => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  }, []);
  return { theme, toggle };
}
