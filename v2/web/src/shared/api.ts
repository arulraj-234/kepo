export const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '');

export function getToken(): string | null {
  try {
    return localStorage.getItem('kepo_token');
  } catch {
    return null;
  }
}

export function getStoredUser<T = Record<string, unknown>>(): T | null {
  try {
    const raw = localStorage.getItem('kepo_user');
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function setAuthSession(token: string, user: unknown): void {
  localStorage.setItem('kepo_token', token);
  localStorage.setItem('kepo_user', JSON.stringify(user));
  window.dispatchEvent(new Event('kepo-auth-change'));
}

export function clearAuthSession(): void {
  localStorage.removeItem('kepo_token');
  localStorage.removeItem('kepo_user');
  window.dispatchEvent(new Event('kepo-auth-change'));
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  // Use a plain object rather than `new Headers()` so CapacitorHttp's native fetch patcher
  // preserves Content-Type and Authorization reliably on Android.
  const headers: Record<string, string> = {};
  if (init.headers instanceof Headers) {
    init.headers.forEach((value, key) => {
      headers[key] = value;
    });
  } else if (Array.isArray(init.headers)) {
    for (const [key, value] of init.headers) {
      headers[key] = value;
    }
  } else if (init.headers) {
    Object.assign(headers, init.headers);
  }
  if (init.body && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  let data: any = null;
  if (isJson) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith('/v2/auth/login') && !path.startsWith('/v2/auth/register')) {
      clearAuthSession();
    }
    let msg = `Request failed (${res.status})`;
    if (data) {
      if (typeof data.detail === 'string' && data.detail) {
        msg = data.detail;
      } else if (Array.isArray(data.detail) && data.detail.length > 0) {
        msg = data.detail
          .map((item: { msg?: string; loc?: (string | number)[] }) => {
            const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : '';
            return field ? `${field}: ${item.msg || 'invalid value'}` : item.msg || 'Invalid input';
          })
          .join('; ');
      } else if (typeof data.error === 'string' && data.error) {
        msg = data.error;
      }
    }
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
