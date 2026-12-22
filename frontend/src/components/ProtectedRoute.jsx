import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { ShellSkeleton } from "./Skeleton.jsx";

/** Exige sessão válida (GET /auth/me) antes de renderizar as telas internas. */
export default function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    // Esqueleto do app inteiro: no cold start da API a conferência pode levar
    // alguns segundos, e o layout já aparece no lugar certo.
    return <ShellSkeleton />;
  }

  if (status !== "authenticated") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
