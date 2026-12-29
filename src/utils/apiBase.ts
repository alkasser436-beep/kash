const SERVER_URL_KEY = 'raseed_server_url';

export function isNativePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function getApiBase(): string {
  if (typeof window === 'undefined') return '';
  try {
    const sp = new URLSearchParams(window.location.search);
    const fromQuery = sp.get('server');
    if (fromQuery) {
      const normalized = normalizeServerUrl(fromQuery);
      if (normalized) {
        localStorage.setItem(SERVER_URL_KEY, normalized);
        return normalized;
      }
    }
    const saved = localStorage.getItem(SERVER_URL_KEY);
    if (saved) return normalizeServerUrl(saved);
  } catch {
    // Ignore storage errors
  }
  return '';
}

export function setApiBase(raw: string): string {
  const normalized = normalizeServerUrl(raw);
  try {
    if (normalized) localStorage.setItem(SERVER_URL_KEY, normalized);
    else localStorage.removeItem(SERVER_URL_KEY);
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

export function apiUrl(path: string, explicitBase?: string): string {
  const base = explicitBase !== undefined ? normalizeServerUrl(explicitBase) : getApiBase();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}
