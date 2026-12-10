import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import BrandMark from "./BrandMark.jsx";

/** Exige sessão válida (GET /auth/me) antes de renderizar as telas internas. */
export default function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return (
      <div className="page-loading" role="status">
        <span className="page-loading__mark">
          <BrandMark />
        </span>
        Conferindo sua sessão…
      </div>
    );
  }

  if (status !== "authenticated") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
