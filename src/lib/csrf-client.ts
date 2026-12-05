const CSRF_COOKIE_NAME = "ankit_admin_csrf";

/**
 * Reads the session-bound CSRF token from document.cookie for mutating Admin Studio requests.
 */
export function getAdminCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const cookies = document.cookie ? document.cookie.split(";") : [];
  for (const part of cookies) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${CSRF_COOKIE_NAME}=`)) {
      return decodeURIComponent(trimmed.slice(CSRF_COOKIE_NAME.length + 1));
    }
  }
  return null;
}

/**
 * Appends the X-CSRF-Token header onto Admin Studio state-changing fetch options.
 */
export function withAdminCsrfHeaders(init?: HeadersInit): Headers {
  const headers = new Headers(init);
  const token = getAdminCsrfToken();
  if (token) {
    headers.set("X-CSRF-Token", token);
  }
  return headers;
}
