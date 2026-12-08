export function apiFetch(input, init = {}) {
  const headers = new Headers(init.headers || {});
  if (typeof document !== 'undefined') {
    const csrfCookie = document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('naviguard_csrf='));
    if (csrfCookie) {
      headers.set('X-CSRF-Token', csrfCookie.slice('naviguard_csrf='.length));
    }
  }

  return fetch(input, { ...init, headers, credentials: 'same-origin' }).then((response) => {
    if (response.status === 401) {
      window.dispatchEvent(new Event('naviguard:unauthorized'));
    }
    return response;
  });
}
