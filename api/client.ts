import { auth } from '../firebaseConfig';
import { AppError } from '../utils/errorHandler';
import { debugLog, debugWarn } from '../utils/debugLogger';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
const getBaseUrl = (): string => {
  // 1. Explicit API URL defined in .env always wins, including on web.
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configuredUrl) {
    const trimmed = configuredUrl.replace(/\/+$/, '');
    try {
      const parsed = new URL(trimmed);
      if (!/\/api(\/|$)/i.test(parsed.pathname)) {
        return `${trimmed}/api/v1`;
      }
    } catch {
      // Relative or non-absolute URL: use exactly what was configured.
    }
    return trimmed;
  }

  // 2. Web: local dev talks to the same host on port 5000; deployed web
  //    falls back to a same-origin API path instead of forcing port 5000.
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    const webHost = window.location.hostname;
    const isLocalWeb =
      webHost === 'localhost' ||
      webHost === '127.0.0.1' ||
      webHost === '[::1]' ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(webHost);
    return __DEV__ || isLocalWeb
      ? `http://${webHost}:5000/api/v1`
      : `${window.location.origin}/api/v1`;
  }

  // 3. In development fallback, dynamically connect to active Metro host IP
  if (__DEV__) {
    const hostUri = Constants.expoConfig?.hostUri || (Constants as any).manifest2?.extra?.expoGo?.debuggerHost;
    if (hostUri) {
      const hostIp = hostUri.split(':')[0];
      if (hostIp && hostIp !== 'localhost' && hostIp !== '127.0.0.1') {
        return `http://${hostIp}:5000/api/v1`;
      }
    }
  }

  if (__DEV__) {
    return Platform.OS === 'android'
      ? 'http://10.0.2.2:5000/api/v1'
      : 'http://localhost:5000/api/v1';
  }

  throw new AppError(
    'API base URL is not configured for this build. Set EXPO_PUBLIC_API_URL.',
    'API_URL_NOT_CONFIGURED',
    500
  );
};

export function getApiBaseUrl(): string {
  return getBaseUrl();
}

/**
 * Fire-and-forget wake-up for a cold backend (Render sleeps when idle).
 * Called from the login screen so the instance starts booting while the user
 * types their credentials. Never throws and never blocks.
 */
export function warmUpBackendApi(): void {
  try {
    const origin = getBaseUrl().replace(/\/api\/v1\/?$/i, '');
    void fetch(`${origin}/health`).catch(() => {});
  } catch {
    // Warmup is best-effort only.
  }
}

export async function apiClient<T = any>(
  endpoint: string,
  options: RequestInit = {},
  clientOptions: { timeoutMs?: number; isRetry?: boolean } = {}
): Promise<T> {
  const currentUser = auth.currentUser;
  let token = '';

  if (currentUser) {
    try {
      token = await currentUser.getIdToken();
    } catch {
      token = '';
    }
  }

  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (options.body !== undefined && options.body !== null && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const baseUrl = getBaseUrl();
  const url = `${baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
  const method = (options.method || 'GET').toUpperCase();
  const startedAt = Date.now();
  debugLog('API', `${method} ${endpoint}`, {
    authenticated: !!currentUser,
    uid: currentUser?.uid ?? null,
  });

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  // Auth bootstrap calls need headroom for a cold backend; reads keep the fast
  // 8s ceiling so a broken screen cannot hang for a minute. Writes get longer:
  // the request cannot be aborted (see below), so a timed-out write may still
  // land on the server and a user retry would then duplicate it.
  const isRead = method === 'GET' || method === 'HEAD';
  const timeoutMs = clientOptions.timeoutMs ?? (isRead ? 8000 : 20000);
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error('REQUEST_TIMEOUT'));
    }, timeoutMs);
  });

  // Strip signal to avoid Expo Android NativeRequest crash
  const { signal: _ignoredSignal, ...fetchOptions } = options;

  const fetchPromise = (async () => {
    return await fetch(url, {
      ...fetchOptions,
      headers,
    });
  })();

  try {
    const response = await Promise.race([fetchPromise, timeoutPromise]);
    if (timeoutId) clearTimeout(timeoutId);

    const data = await parseJsonBody(response);
    if (data === NOT_JSON) {
      // Not our API envelope: typically a proxy/platform error page (Fly 502
      // while the app restarts) or an empty 204.
      if (response.ok) return undefined as T;
      const unreachable = response.status === 502 || response.status === 503 || response.status === 504;
      debugWarn('API', `${method} ${endpoint} non-JSON response`, {
        status: response.status,
        durationMs: Date.now() - startedAt,
      });
      throw new AppError(
        unreachable
          ? 'The server is temporarily unavailable. Please try again in a moment.'
          : `Unexpected response from the server (HTTP ${response.status}).`,
        unreachable ? 'NETWORK_ERROR' : 'BAD_RESPONSE',
        response.status
      );
    }
    debugLog('API', `${method} ${endpoint} response`, {
      status: response.status,
      ok: response.ok,
      durationMs: Date.now() - startedAt,
      success: data?.success,
    });

    // The login on this device is no longer accepted (password changed, or an
    // old token): renew it once. If it was really ended, Firebase signs the user
    // out here and the auth guard opens the login page.
    if (response.status === 401 && data?.error?.code === 'INVALID_TOKEN' && currentUser && endpoint !== '/auth/logout') {
      if (!clientOptions.isRetry) {
        const renewed = await currentUser.getIdToken(true).then(
          () => true,
          () => false
        );
        if (renewed) return await apiClient<T>(endpoint, options, { ...clientOptions, isRetry: true });
      }
      throw new AppError('Your session has ended. Please sign in again.', 'SESSION_ENDED', 401);
    }

    if (!response.ok || data.success === false) {
      const msg = data?.error?.message || `HTTP Error ${response.status}`;
      const code = data?.error?.code || 'API_ERROR';
      debugWarn('API', `${method} ${endpoint} rejected`, {
        status: response.status,
        code,
        message: msg,
        durationMs: Date.now() - startedAt,
      });
      throw new AppError(msg, code, response.status);
    }

    return (data.data !== undefined ? data.data : data) as T;
  } catch (error: any) {
    if (timeoutId) clearTimeout(timeoutId);
    if (error instanceof AppError) throw error;
    const isTimeout = error.message === 'REQUEST_TIMEOUT';
    debugWarn('API', `${method} ${endpoint} network failure`, {
      url,
      timeout: isTimeout,
      message: error.message,
      durationMs: Date.now() - startedAt,
    });
    console.log(`[API Client Network Info] Fastify API at ${url} ${isTimeout ? `timed out after ${timeoutMs}ms` : 'unavailable'} (${error.message}).`);
    throw new AppError(networkErrorMessage({ isTimeout, isRead, url }), 'NETWORK_ERROR', 503);
  }
}

const NOT_JSON = Symbol('NOT_JSON');

/** Parse the body as JSON, or NOT_JSON when it is empty or not JSON. */
async function parseJsonBody(response: Response): Promise<any | typeof NOT_JSON> {
  let text: string;
  try {
    text = await response.text();
  } catch {
    return NOT_JSON;
  }
  if (!text.trim()) return NOT_JSON;
  try {
    return JSON.parse(text);
  } catch {
    return NOT_JSON;
  }
}

/**
 * User-facing text for a request that never got an API response. The LAN
 * troubleshooting hint only makes sense for developers running a local server.
 */
function networkErrorMessage({ isTimeout, isRead, url }: { isTimeout: boolean; isRead: boolean; url: string }): string {
  if (__DEV__) {
    return isTimeout
      ? `Connection timed out connecting to backend server at ${url}. Ensure mobile phone and PC are on the same Wi-Fi.`
      : `API Network Error: Could not connect to backend server at ${url}.`;
  }
  if (isTimeout && !isRead) {
    return 'The server is taking longer than expected. Your change may still have been saved. Please check before trying again.';
  }
  return isTimeout
    ? 'The server is taking too long to respond. Please check your connection and try again.'
    : 'Could not reach the server. Please check your internet connection and try again.';
}
