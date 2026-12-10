import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { UNAUTHORIZED_EVENT, authApi, clearToken, getToken, setToken } from "../services/api.js";

const AuthContext = createContext(null);

/**
 * status: "loading"        — validando o token salvo (GET /auth/me)
 *         "authenticated"  — Dono identificado em `user`
 *         "anonymous"      — sem sessão válida
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState(() => (getToken() ? "loading" : "anonymous"));
  const [sessionMessage, setSessionMessage] = useState(null);

  // Valida o token salvo ao abrir a aplicação.
  useEffect(() => {
    if (!getToken()) return undefined;
    const controller = new AbortController();
    authApi
      .me({ signal: controller.signal })
      .then((me) => {
        setUser(me);
        setStatus("authenticated");
      })
      .catch((error) => {
        if (error?.name === "AbortError") return;
        clearToken();
        setUser(null);
        setStatus("anonymous");
      });
    return () => controller.abort();
  }, []);

  const statusRef = useRef(status);
  statusRef.current = status;

  // Qualquer 401 em rota protegida encerra a sessão (token expirado/inválido).
  useEffect(() => {
    const onUnauthorized = () => {
      if (statusRef.current === "authenticated") {
        setSessionMessage("Sua sessão expirou. Entre novamente.");
      }
      setUser(null);
      setStatus("anonymous");
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const login = useCallback(async (email, password) => {
    const { access_token: token, user: me } = await authApi.login(email.trim(), password);
    setToken(token);
    setUser(me);
    setSessionMessage(null);
    setStatus("authenticated");
    return me;
  }, []);

  const register = useCallback(
    async (name, email, password) => {
      await authApi.register(name.trim(), email.trim(), password);
      return login(email, password);
    },
    [login],
  );

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
    setSessionMessage(null);
    setStatus("anonymous");
  }, []);

  /** Atualiza campos do Dono sem nova requisição (ex.: reminders_enabled). */
  const patchUser = useCallback((changes) => {
    setUser((current) => (current ? { ...current, ...changes } : current));
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      isLoading: status === "loading",
      isAuthenticated: status === "authenticated",
      sessionMessage,
      login,
      register,
      logout,
      patchUser,
    }),
    [user, status, sessionMessage, login, register, logout, patchUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth deve ser usado dentro de <AuthProvider>.");
  return context;
}
