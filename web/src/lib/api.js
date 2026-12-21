export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const headers = { accept: 'application/json' };
  let payload;

  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: payload,
      credentials: 'same-origin',
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Unable to reach the server. Please try again.');
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message = data?.error || `Request failed (${response.status}).`;
    if (response.status === 401 && path !== '/api/auth/login') {
      window.dispatchEvent(new CustomEvent('tvtrack:unauthorized'));
    }
    throw new ApiError(message, response.status);
  }
  return data;
}

export const login = (username, password) =>
  api('/api/auth/login', { method: 'POST', body: { username, password } });

export const logout = () => api('/api/auth/logout', { method: 'POST' });

export const getMe = () => api('/api/auth/me');

export const getUsers = () => api('/api/users');

export const getWatches = () => api('/api/watches');

export const getWatch = (id) => api(`/api/watches/${id}`);

export const createWatch = (watch) =>
  api('/api/watches', { method: 'POST', body: watch });

export const updateWatchState = (id, state, date) =>
  api(`/api/watches/${id}/state`, {
    method: 'PUT',
    body: date === undefined ? { state } : { state, date },
  });

export const patchWatchDates = (id, patch) =>
  api(`/api/watches/${id}/dates`, { method: 'PATCH', body: patch });

export const patchMyWatchData = (id, patch) =>
  api(`/api/watches/${id}/me`, { method: 'PATCH', body: patch });

export const addWatchParticipants = (id, userIds) =>
  api(`/api/watches/${id}/participants`, { method: 'POST', body: { userIds } });

export const removeWatchParticipant = (id, userId) =>
  api(`/api/watches/${id}/participants/${userId}`, { method: 'DELETE' });

export const deleteWatch = (id) => api(`/api/watches/${id}`, { method: 'DELETE' });

export function searchTitles(query, { page = 1, signal } = {}) {
  const params = new URLSearchParams({ q: query });
  if (page > 1) params.set('page', String(page));
  return api(`/api/search?${params}`, { signal });
}

export const getTitle = (type, id) => api(`/api/${type}/${id}`);

export const getSeason = (tvId, seasonNumber) =>
  api(`/api/tv/${tvId}/season/${seasonNumber}`);

export const getRecommendations = (payload) =>
  api('/api/recommendations', { method: 'POST', body: payload });
