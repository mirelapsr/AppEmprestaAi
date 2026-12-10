import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Contacts from "./pages/Contacts.jsx";
import History from "./pages/History.jsx";
import Inventory from "./pages/Inventory.jsx";
import Loans from "./pages/Loans.jsx";
import Login from "./pages/Login.jsx";
import NotFound from "./pages/NotFound.jsx";
import Reminders from "./pages/Reminders.jsx";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/emprestimos" replace />} />
          <Route path="/emprestimos" element={<Loans />} />
          <Route path="/acervo" element={<Inventory />} />
          <Route path="/contatos" element={<Contacts />} />
          {/* Aceita ?objeto=<id>, ?amigo=<id> e ?ordem=asc */}
          <Route path="/historico" element={<History />} />
          <Route path="/lembretes" element={<Reminders />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}
