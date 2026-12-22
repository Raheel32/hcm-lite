// One place for every call to the backend: adds the token, turns errors into readable messages.

const BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");
const TOKEN_KEY = "hcm_token";

// sessionStorage: the login ends when the tab closes, which suits an HR app with salary data.
export function getToken() {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* storage blocked: the user just has to log in again */ }
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// FastAPI sends errors as {detail: "text"} or, for validation, {detail: [{loc, msg}, ...]}
function readableDetail(detail) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d) => {
        // ["body", "admin_email"] -> "Admin email"
        const raw = Array.isArray(d.loc) ? d.loc.filter((p) => p !== "body").join(" ") : "";
        const field = raw ? raw.charAt(0).toUpperCase() + raw.slice(1).replaceAll("_", " ") : "";
        const msg = (d.msg || "").replace(/^Value error, /, "");
        return field && !msg.startsWith(field) ? `${field}: ${msg}` : msg; // not "Phone: Phone must be…"
      })
      .join("\n");
  }
  return "Something went wrong";
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function api(path, { method = "GET", body, headers = {}, raw = false } = {}) {
  const token = getToken();
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && token) onUnauthorized(); // token expired or the session was ended

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try { message = readableDetail((await res.json()).detail); } catch { /* not JSON */ }
    throw new ApiError(res.status, message);
  }
  if (raw) return res;
  if (res.status === 204) return null;
  return res.json();
}
