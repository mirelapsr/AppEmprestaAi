// Máscaras e validações de dados pessoais — espelham backend/app/core/validators.py.

export const onlyDigits = (value = "") => String(value).replace(/\D/g, "");

/** (XX) XXXX-XXXX (fixo, 10 dígitos) ou (XX) XXXXX-XXXX (celular, 11). Aplica-se durante a digitação. */
export function formatPhone(value = "") {
  const d = onlyDigits(value).slice(0, 11);
  if (!d) return "";
  if (d.length <= 2) return `(${d}`;
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  if (rest.length <= 4) return `(${ddd}) ${rest}`;
  const split = d.length === 11 ? 5 : 4;
  return `(${ddd}) ${rest.slice(0, split)}-${rest.slice(split)}`;
}
export const PHONE_MAX_LENGTH = 15; // "(11) 98765-4321"

/** Mensagem de erro do telefone, ou null se válido. */
export function phoneError(value) {
  const d = onlyDigits(value);
  if (!d) return "Informe o telefone.";
  if (d.length !== 10 && d.length !== 11) return "Informe o telefone com DDD: 10 dígitos (fixo) ou 11 (celular).";
  if (d[0] === "0" || d[1] === "0") return "DDD inválido. Informe o DDD sem o zero inicial, ex.: (11).";
  if (d.length === 11 && d[2] !== "9") return "Celular com 11 dígitos deve começar com 9 após o DDD.";
  return null;
}

/** 000.000.000-00 durante a digitação. */
export function formatCpf(value = "") {
  const d = onlyDigits(value).slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}
export const CPF_MAX_LENGTH = 14;

export function isValidCpf(value) {
  const d = onlyDigits(value);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i += 1) sum += Number(d[i]) * (size + 1 - i);
    if (((sum * 10) % 11) % 10 !== Number(d[size])) return false;
  }
  return true;
}
