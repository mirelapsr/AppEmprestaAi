import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { RemindersProvider } from "../contexts/RemindersContext.jsx";
import { ToastProvider } from "../contexts/ToastContext.jsx";
import BrandMark from "./BrandMark.jsx";
import Icon from "./Icon.jsx";
import ReminderBar from "./ReminderBar.jsx";
import SimulatedDateControl from "./SimulatedDateControl.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import "./Layout.css";

export const NAV_ITEMS = [
  { to: "/emprestimos", label: "Empréstimos" },
  { to: "/acervo", label: "Meu acervo" },
  { to: "/contatos", label: "Contatos" },
  { to: "/historico", label: "Histórico" },
  { to: "/lembretes", label: "Lembretes" },
];

/** Shell da área autenticada: cabeçalho, lembretes do dia, abas e conteúdo. */
export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <ToastProvider>
      <RemindersProvider>
        <a className="skip-link" href="#conteudo">
          Pular para o conteúdo
        </a>
        <div className="shell">
          <header className="topline">
            <NavLink to="/emprestimos" className="brand" aria-label="Empresta Aí — início">
              <BrandMark />
              <span className="brand__text">
                <span className="brand__name">Empresta Aí</span>
                <span className="brand__tagline">Acervo pessoal de empréstimos</span>
              </span>
            </NavLink>

            <SimulatedDateControl />

            <div className="account">
              <span className="account__who">
                <span className="account__label">Dono</span>
                <span className="account__name" title={user?.email}>
                  {user?.name}
                </span>
              </span>
              <span className="account__actions">
                <ThemeToggle />
                <button type="button" className="button button--ghost button--small" onClick={handleLogout}>
                  <Icon name="logout" size={15} />
                  Sair
                </button>
              </span>
            </div>
          </header>

          <ReminderBar />

          <nav className="tabs" aria-label="Seções">
            {NAV_ITEMS.map((item) => (
              <NavLink key={item.to} to={item.to} className="tabs__item">
                {item.label}
              </NavLink>
            ))}
          </nav>

          <main id="conteudo" className="content" tabIndex={-1}>
            <Outlet />
          </main>

          <footer className="footer">
            <span>Prazos vencem às 23:59:59 no horário de Brasília (America/Sao_Paulo).</span>
            <span>Empresta Aí · v0.1</span>
          </footer>
        </div>
      </RemindersProvider>
    </ToastProvider>
  );
}
