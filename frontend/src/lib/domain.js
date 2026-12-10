// Vocabulário do domínio — espelha backend/app/core/domain.py.

export const CATEGORIES = ["Ferramentas", "Livros", "Eletrônicos", "Jogos", "Outros"];

/** Do melhor para o pior; estrelas: Novo 5 … Inutilizado 1. */
export const CONSERVATION_STATES = ["Novo", "Bom", "Desgastado", "Danificado", "Inutilizado"];
export const CONSERVATION_STARS = { Inutilizado: 1, Danificado: 2, Desgastado: 3, Bom: 4, Novo: 5 };

export const ITEM_STATUSES = ["Disponível", "Emprestado", "Perdido", "Arquivado"];
export const LOAN_STATUSES = ["Ativo", "Atrasado", "Encerrado", "Perdido"];
export const OPEN_LOAN_STATUSES = ["Ativo", "Atrasado"];

export const RETURN_CONDITIONS = [
  { value: "Sem Alteração", hint: "Conservação mantida." },
  { value: "Dano Leve", hint: "Conservação mantida; alerta no próximo empréstimo." },
  { value: "Dano Grave", hint: "Conservação passa para Danificado." },
  { value: "Inutilizado", hint: "Objeto fica bloqueado para novos empréstimos." },
];

/** RN05 — prazo padrão por categoria (dias). */
export const DEFAULT_LOAN_DAYS = { Ferramentas: 7, Eletrônicos: 14, Livros: 30, Jogos: 30, Outros: 15 };

export const MIN_LOAN_DAYS = 1;
export const MAX_LOAN_DAYS = 365;
export const MAX_RENEWALS = 3;

/** Nº 0001 */
export function recordNumber(id) {
  return `N° ${String(id).padStart(4, "0")}`;
}

/** Mensagem de erro da API com a regra de negócio, quando houver. */
export function errorText(error) {
  if (!error) return "";
  return error.rule ? `${error.message} (${error.rule})` : error.message;
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}
