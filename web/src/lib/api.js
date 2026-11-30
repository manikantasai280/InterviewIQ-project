const BASE = "/api";
const TOKEN_KEY = "iq_token";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  set token(v) { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); },
};

async function request(path, { method = "GET", json, form, body, token, signal } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload = body;
  if (json !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(json); }
  if (form) payload = form;
  let res;
  try {
    res = await fetch(BASE + path, { method, headers, body: payload, signal });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new ApiError("Cannot reach the server. Check that the backend is running.", 0);
  }
  if (res.status === 401 && token) {
    auth.token = null;
    window.dispatchEvent(new Event("iq:logout"));
  }
  if (!res.ok) {
    let msg = "Something went wrong. Please try again.";
    try {
      const d = (await res.json()).detail;
      if (typeof d === "string") msg = d;
      else if (Array.isArray(d)) msg = d.map((x) => x.msg).join(". ");
    } catch { /* not JSON */ }
    throw new ApiError(msg, res.status);
  }
  return res.status === 204 ? null : res.json();
}

// ---- recruiter (needs the login token) ----
export const api = {
  get: (p) => request(p, { token: auth.token }),
  post: (p, json) => request(p, { method: "POST", json, token: auth.token }),
  put: (p, json) => request(p, { method: "PUT", json, token: auth.token }),
  upload: (p, file) => {
    const form = new FormData();
    form.append("file", file);
    return request(p, { method: "POST", form, token: auth.token });
  },
  async login(email, password) {
    const form = new URLSearchParams({ username: email, password });
    const res = await fetch(BASE + "/auth/login", { method: "POST", body: form });
    if (!res.ok) throw new ApiError("Incorrect email or password.", res.status);
    auth.token = (await res.json()).access_token;
  },
  register: (full_name, email, password) =>
    request("/auth/register", { method: "POST", json: { full_name, email, password, role: "recruiter" } }),
};

// ---- candidate (identified by interview id + access code, no login) ----
export const candidate = {
  post: (path, access, extra = {}, signal) =>
    request("/candidate" + path, { method: "POST", json: { ...access, ...extra }, signal }),
};
