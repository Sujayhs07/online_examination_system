const AUTH_TOKEN_STORAGE = "secureexam_auth_token";

export function getAuthToken() {
  return sessionStorage.getItem(AUTH_TOKEN_STORAGE) || "";
}

export function setAuthToken(token) {
  if (token) {
    sessionStorage.setItem(AUTH_TOKEN_STORAGE, token);
  } else {
    sessionStorage.removeItem(AUTH_TOKEN_STORAGE);
  }
}

export async function apiRequest(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  const token = getAuthToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (res.headers.get("Content-Type")?.includes("text/csv")) {
    return res.text();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export async function loginWithCredentials({ email, password, role }) {
  const data = await apiRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password, role }),
  });
  setAuthToken(data.token);
  return data.user;
}

export async function loginDemo(userId) {
  const data = await apiRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId }),
  });
  setAuthToken(data.token);
  return data.user;
}

export async function logoutSession() {
  try {
    await apiRequest("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
  } catch {
    // ignore
  }
  setAuthToken("");
}

export async function downloadAuthenticatedFile(path, fallbackFilename) {
  const headers = {};
  const token = getAuthToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const res = await fetch(path, { headers });
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
