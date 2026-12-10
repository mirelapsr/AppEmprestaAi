import { Link } from "react-router-dom";
import PageHeader from "../components/PageHeader.jsx";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Página não encontrada" />
      <div className="empty">
        <span className="empty__title">Esta ficha não existe no arquivo</span>
        <Link to="/emprestimos">Voltar para Empréstimos</Link>
      </div>
    </>
  );
}
