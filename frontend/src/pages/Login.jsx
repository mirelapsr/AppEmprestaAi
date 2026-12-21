import { useEffect, useId, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import BrandMark from "../components/BrandMark.jsx";
import Icon from "../components/Icon.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import SafeImage from "../components/SafeImage.jsx";
import ThemeToggle from "../components/ThemeToggle.jsx";
import "./Login.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MODES = {
  login: { title: "Entrar", submit: "Entrar", busy: "Entrando…" },
  register: { title: "Criar conta", submit: "Criar conta", busy: "Criando conta…" },
};
const DEV_USER = { email: "dono@example.com", password: "emprestaai123" };

function validate(mode, values) {
  const errors = {};
  if (mode === "register" && values.name.trim().length < 2) {
    errors.name = "Informe seu nome (mínimo de 2 caracteres).";
  }
  if (!EMAIL_RE.test(values.email.trim())) errors.email = "Informe um e-mail válido, como nome@exemplo.com.";
  if (!values.password) {
    errors.password = "Informe sua senha.";
  } else if (mode === "register") {
    if (values.password.length < 8) errors.password = "A senha precisa ter pelo menos 8 caracteres.";
    else if (new TextEncoder().encode(values.password).length > 72) errors.password = "A senha pode ter no máximo 72 bytes.";
    if (values.confirm !== values.password) errors.confirm = "As senhas não conferem.";
  }
  return errors;
}

function Field({ id, label, error, hint, children }) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {children({ "aria-invalid": error ? true : undefined, "aria-describedby": [hintId, errorId].filter(Boolean).join(" ") || undefined })}
      {hint && !error ? (
        <span id={hintId} className="field__hint">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className="field__error">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export default function Login() {
  const { status, login, register, sessionMessage } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || "/emprestimos";

  const [mode, setMode] = useState("login");
  const [values, setValues] = useState({ name: "", email: "", password: "", confirm: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const firstFieldRef = useRef(null);
  const formErrorRef = useRef(null);
  const uid = useId();

  useEffect(() => {
    firstFieldRef.current?.focus();
  }, [mode]);

  if (status === "authenticated") return <Navigate to={from} replace />;

  const copy = MODES[mode];
  const id = (name) => `${uid}-${name}`;

  const switchMode = (next) => {
    if (next === mode) return;
    setMode(next);
    setErrors({});
    setFormError(null);
    setValues((v) => ({ ...v, password: "", confirm: "" }));
  };

  // Atalho de desenvolvimento: preenche o usuário do seed sem enviar o formulário.
  const fillDevCredentials = () => {
    switchMode("login");
    setErrors({});
    setFormError(null);
    setValues((v) => ({ ...v, email: DEV_USER.email, password: DEV_USER.password }));
  };

  const update = (name) => (event) => {
    const { value } = event.target;
    setValues((v) => ({ ...v, [name]: value }));
    if (errors[name]) setErrors((e) => ({ ...e, [name]: undefined }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const found = validate(mode, values);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) {
      document.getElementById(id(Object.keys(found)[0]))?.focus();
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "login") await login(values.email, values.password);
      else await register(values.name, values.email, values.password);
      navigate(from, { replace: true });
    } catch (err) {
      setErrors(err.fields || {});
      setFormError(
        err.status === 409 ? `${err.message} Entre com sua senha ou use outro e-mail.` : err.message,
      );
      setSubmitting(false);
      requestAnimationFrame(() => formErrorRef.current?.focus());
    }
  };

  return (
    <div className="login">
      {/* Celular (< 768px): banner panorâmico da sala com os objetos emprestáveis.
          Tablet e desktop: a estante ilustrada. O <picture> faz cada tela baixar
          só a sua imagem; o srcset entrega ao celular a versão de 768 ou 1536px. */}
      <div className="login__art">
        <picture>
          <source media="(min-width: 768px)" srcSet="/login-shelf.jpg" width="2048" height="2048" />
          <SafeImage
            className="login__art-img"
            src="/headerEmprestaAi.jpeg"
            srcSet="/headerEmprestaAi-768.jpeg 768w, /headerEmprestaAi-1536.jpeg 1536w, /headerEmprestaAi.jpeg 3456w"
            sizes="100vw"
            fallback="/login-shelf.jpg"
            alt="Ilustração de uma sala com estante de livros, discos, toca-discos, jogos, ferramentas, aspirador e um gato dormindo: objetos que podem ser emprestados aos amigos."
            width="3456"
            height="1152"
            decoding="async"
            fetchPriority="high"
          />
        </picture>
      </div>

      <div className="login__panel">
        <header className="login__brand">
          <BrandMark size={52} />
          <div>
            <p className="login__name">Empresta Aí</p>
            <p className="login__tagline">Saiba sempre com quem estão as suas coisas.</p>
          </div>
          <ThemeToggle className="login__theme" />
        </header>

        <main className="login-card">
          <div className="login-card__tabs" role="tablist" aria-label="Acesso">
            {Object.entries(MODES).map(([key, m]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={id(`tab-${key}`)}
                aria-selected={mode === key}
                aria-controls={id("panel")}
                className="login-card__tab"
                onClick={() => switchMode(key)}
              >
                {m.title}
              </button>
            ))}
          </div>

          <section
            className="login-card__body"
            role="tabpanel"
            id={id("panel")}
            aria-labelledby={id(`tab-${mode}`)}
            aria-busy={submitting || undefined}
          >
            <span className="paper-clip" aria-hidden="true" />
            <div className="login-card__head">
              <h1>{copy.title}</h1>
            </div>
            <p className="login-card__lede">
              {mode === "login"
                ? "Acesse seu acervo, seus empréstimos e os lembretes de prazo."
                : "Cadastre-se para registrar seus objetos e controlar o que emprestou."}
            </p>

            {sessionMessage && mode === "login" && !formError ? (
              <p className="notice login-card__notice" role="status">
                <Icon name="alert" size={16} />
                {sessionMessage}
              </p>
            ) : null}

            {formError ? (
              <p className="notice login-card__notice" role="alert" tabIndex={-1} ref={formErrorRef}>
                <Icon name="alert" size={16} />
                {formError}
              </p>
            ) : null}

            <form className="login-card__form" onSubmit={handleSubmit} noValidate>
              {mode === "register" ? (
                <Field id={id("name")} label="Nome" error={errors.name}>
                  {(a11y) => (
                    <input
                      {...a11y}
                      ref={firstFieldRef}
                      id={id("name")}
                      className="input"
                      name="name"
                      autoComplete="name"
                      value={values.name}
                      onChange={update("name")}
                    />
                  )}
                </Field>
              ) : null}

              <Field id={id("email")} label="E-mail" error={errors.email}>
                {(a11y) => (
                  <input
                    {...a11y}
                    ref={mode === "login" ? firstFieldRef : undefined}
                    id={id("email")}
                    className="input"
                    type="email"
                    name="email"
                    inputMode="email"
                    autoComplete={mode === "login" ? "username" : "email"}
                    placeholder="nome@exemplo.com"
                    value={values.email}
                    onChange={update("email")}
                  />
                )}
              </Field>

              <Field
                id={id("password")}
                label="Senha"
                error={errors.password}
                hint={mode === "register" ? "Mínimo de 8 caracteres." : undefined}
              >
                {(a11y) => (
                  <div className="password">
                    <input
                      {...a11y}
                      id={id("password")}
                      className="input"
                      type={showPassword ? "text" : "password"}
                      name="password"
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      value={values.password}
                      onChange={update("password")}
                    />
                    <button
                      type="button"
                      className="password__toggle"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-pressed={showPassword}
                      aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    >
                      <Icon name={showPassword ? "eyeOff" : "eye"} size={18} />
                    </button>
                  </div>
                )}
              </Field>

              {mode === "register" ? (
                <Field id={id("confirm")} label="Confirmar senha" error={errors.confirm}>
                  {(a11y) => (
                    <input
                      {...a11y}
                      id={id("confirm")}
                      className="input"
                      type={showPassword ? "text" : "password"}
                      name="confirm"
                      autoComplete="new-password"
                      value={values.confirm}
                      onChange={update("confirm")}
                    />
                  )}
                </Field>
              ) : null}

              <button type="submit" className="button button--block login-card__submit" disabled={submitting}>
                {submitting ? <span className="login-card__spinner" aria-hidden="true" /> : null}
                {submitting ? copy.busy : copy.submit}
              </button>
            </form>

            <p className="login-card__switch">
              {mode === "login" ? "Ainda não tem conta?" : "Já tem conta?"}{" "}
              <button type="button" className="link-button" onClick={() => switchMode(mode === "login" ? "register" : "login")}>
                {mode === "login" ? "Criar conta" : "Entrar"}
              </button>
            </p>
          </section>
        </main>

        {import.meta.env.DEV ? (
          <div className="login__dev">
            <p>
              Ambiente de desenvolvimento • usuário do seed:{" "}
              <b>{DEV_USER.email}</b> / <b>{DEV_USER.password}</b>
            </p>
            <button type="button" className="login__dev-fill" onClick={fillDevCredentials}>
              Preencher campos
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
