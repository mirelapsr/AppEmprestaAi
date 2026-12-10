// Cliente HTTP da API Empresta Aí.
// - Envia "Authorization: Bearer <token>" automaticamente quando há sessão.
// - Em 401 de rota protegida, limpa a sessão e avisa o AuthContext.
// - Normaliza erros: { status, message, rule, action, fields }.

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
const TOKEN_KEY = "emprestaai.token";

export const UNAUTHORIZED_EVENT = "emprestaai:unauthorized";

// --- Token (localStorage pode estar indisponível em modo privado) ---------

let memoryToken = null;

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? memoryToken;
  } catch {
    return memoryToken;
  }
}

export function setToken(token) {
  memoryToken = token;
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* mantém só em memória */
  }
}

export function clearToken() {
  memoryToken = null;
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* nada a limpar */
  }
}

// --- Erros ----------------------------------------------------------------

export class ApiError extends Error {
  constructor({ status, message, rule = null, action = null, fields = {} }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.rule = rule;
    this.action = action;
    this.fields = fields;
  }
}

// Tradução das mensagens de validação do FastAPI/Pydantic por campo.
const FIELD_MESSAGES = {
  email: "Informe um e-mail válido.",
  password: "A senha deve ter entre 8 e 72 caracteres.",
  name: "Informe o nome (mínimo de 2 caracteres).",
  phone: "Informe o telefone com DDD: 10 dígitos (fixo) ou 11 (celular).",
  cpf: "CPF inválido. Confira os 11 dígitos.",
  file: "Envie uma imagem JPEG, PNG ou WebP.",
};

function parseValidationErrors(detail) {
  const fields = {};
  for (const err of detail) {
    const field = Array.isArray(err.loc) ? err.loc[err.loc.length - 1] : "form";
    if (fields[field]) continue;
    // Mensagens dos nossos validadores chegam como "Value error, <mensagem>".
    const custom = typeof err.msg === "string" && err.msg.startsWith("Value error, ")
      ? err.msg.slice("Value error, ".length)
      : null;
    fields[field] = custom || FIELD_MESSAGES[field] || "Valor inválido.";
  }
  return fields;
}

async function toApiError(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    /* corpo vazio ou não-JSON */
  }

  if (response.status === 422 && Array.isArray(body?.detail)) {
    const fields = parseValidationErrors(body.detail);
    return new ApiError({
      status: 422,
      message: Object.values(fields)[0] || "Verifique os dados informados.",
      fields,
    });
  }

  const fallback = {
    401: "Sua sessão expirou. Entre novamente.",
    403: "Você não tem permissão para esta ação.",
    404: "Registro não encontrado.",
    429: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
    500: "O servidor encontrou um erro. Tente novamente em instantes.",
    503: "O servidor está indisponível no momento.",
  }[response.status] || "Não foi possível concluir a operação.";

  return new ApiError({
    status: response.status,
    message: typeof body?.detail === "string" ? body.detail : fallback,
    rule: body?.rule ?? null,
    action: body?.action ?? null,
    // Ex.: 409 {"fields": {"email": "E-mail já cadastrado para Ana."}} → erro no campo.
    fields: body?.fields && typeof body.fields === "object" ? body.fields : {},
  });
}

// --- Requisição -------------------------------------------------------------

function buildUrl(path, params) {
  const url = new URL(`${API_URL}${path.startsWith("/") ? path : `/${path}`}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, value);
    }
  }
  return url;
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown, params?: Record<string, unknown>,
 *           auth?: boolean, signal?: AbortSignal }} options
 *   auth=false: rota pública (login/cadastro) — um 401 não encerra a sessão.
 */
export async function request(path, { method = "GET", body, params, auth = true, signal } = {}) {
  const headers = { Accept: "application/json" };
  // FormData (upload): o navegador define multipart/form-data com o boundary.
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  const token = auth ? getToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(buildUrl(path, params), {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError({
      status: 0,
      message: "Não foi possível conectar ao servidor. Verifique se a API está em execução.",
    });
  }

  if (response.status === 401 && auth) {
    clearToken();
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  }

  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return null;

  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export const api = {
  get: (path, options) => request(path, { ...options, method: "GET" }),
  post: (path, body, options) => request(path, { ...options, method: "POST", body }),
  put: (path, body, options) => request(path, { ...options, method: "PUT", body }),
  patch: (path, body, options) => request(path, { ...options, method: "PATCH", body }),
  delete: (path, options) => request(path, { ...options, method: "DELETE" }),
};

/**
 * Endereço exibível de uma foto: caminhos do upload ("/uploads/items/…") são
 * servidos pela API; URLs externas passam como estão.
 */
export function mediaUrl(path) {
  if (!path) return null;
  return path.startsWith("/uploads/") ? `${API_URL}${path}` : path;
}

// --- Endpoints de autenticação e lembretes ---------------------------------

export const authApi = {
  login: (email, password) => api.post("/auth/login", { email, password }, { auth: false }),
  register: (name, email, password) => api.post("/auth/register", { name, email, password }, { auth: false }),
  me: (options) => api.get("/auth/me", options),
};

export const configApi = {
  // Pública: { demo_mode } — o controle de data simulada só aparece no modo demo.
  get: (options) => api.get("/config", { ...options, auth: false }),
};

export const remindersApi = {
  get: (simulatedDate, options) => api.get("/reminders", { ...options, params: { simulated_date: simulatedDate } }),
  setEnabled: (enabled) => api.patch("/reminders/settings", { reminders_enabled: enabled }),
};

// --- Endpoints de domínio ----------------------------------------------------
// `ref` = data simulada (AAAA-MM-DD): a API avalia situação e prazos nessa data.

const withRef = (ref, params = {}) => ({ ...params, simulated_date: ref });

export const itemsApi = {
  list: (params, options) => api.get("/items", { ...options, params }),
  get: (id, ref, options) => api.get(`/items/${id}`, { ...options, params: withRef(ref) }),
  create: (data) => api.post("/items", data),
  update: (id, data) => api.put(`/items/${id}`, data),
  archive: (id) => api.patch(`/items/${id}/archive`),
  unarchive: (id) => api.patch(`/items/${id}/unarchive`),
  recover: (id, data, ref) => api.patch(`/items/${id}/recover`, data, { params: withRef(ref) }),
  remove: (id) => api.delete(`/items/${id}`),
  uploadPhoto: (id, file) => {
    const form = new FormData();
    form.append("file", file);
    return api.put(`/items/${id}/photo`, form);
  },
};

export const contactsApi = {
  list: (params, options) => api.get("/contacts", { ...options, params }),
  create: (data) => api.post("/contacts", data),
  update: (id, data) => api.put(`/contacts/${id}`, data),
  archive: (id) => api.patch(`/contacts/${id}/archive`),
  unarchive: (id) => api.patch(`/contacts/${id}/unarchive`),
  anonymize: (id) => api.post(`/contacts/${id}/anonymize`),
  remove: (id) => api.delete(`/contacts/${id}`),
};

export const loansApi = {
  list: (ref, params, options) => api.get("/loans", { ...options, params: withRef(ref, { limit: 500, ...params }) }),
  create: (data, ref) => api.post("/loans", data, { params: withRef(ref) }),
  renew: (id, daysAdded, ref) => api.patch(`/loans/${id}/renew`, { days_added: daysAdded }, { params: withRef(ref) }),
  returnLoan: (id, data, ref) => api.patch(`/loans/${id}/return`, data, { params: withRef(ref) }),
  partialReturn: (id, description, ref) =>
    api.post(`/loans/${id}/partial-return`, { description }, { params: withRef(ref) }),
  markLost: (id, lostDate, ref) =>
    api.patch(`/loans/${id}/lost`, { lost_date: lostDate || null }, { params: withRef(ref) }),
};

export const historyApi = {
  list: (params, options) => api.get("/history", { ...options, params }),
};
