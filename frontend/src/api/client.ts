const TOKEN_KEY = "carebridge_access_token";
const USER_KEY = "carebridge_user";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredSession(token: string, user: unknown): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredUser<T>(): T | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, { ...options, headers });
  if (!response.ok) {
    let msg = `Request failed (${response.status})`;
    let code: string | undefined;
    try {
      const data = await response.json();
      if (typeof data.detail === "string") {
        msg = data.detail;
      } else if (data.detail && typeof data.detail === "object") {
        msg = data.detail.message || msg;
        code = data.detail.code;
      }
    } catch {
      // keep fallback message
    }
    throw new ApiError(msg, response.status, code);
  }
  return response.json() as Promise<T>;
}

export async function fetchAuthorizedFileBlobUrl(documentId: string): Promise<string> {
  const token = getStoredToken();
  const res = await fetch(`/api/documents/${documentId}/file`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new ApiError("Unable to load protected document file.", res.status);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
