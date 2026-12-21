const TMDB_TOKEN = process.env.TMDB_TOKEN;
const TMDB_API_KEY = process.env.TMDB_API_KEY;
if (!TMDB_TOKEN && !TMDB_API_KEY) {
  console.error('Missing required environment variable: TMDB_TOKEN or TMDB_API_KEY');
  process.exit(1);
}

const BASE_URL = (process.env.TMDB_BASE_URL || 'https://api.themoviedb.org/3').replace(/\/+$/, '');
const IMAGE_BASE_URL = 'https://image.tmdb.org/t/p';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export class TmdbError extends Error {
  constructor(upstreamStatus, message) {
    super(message);
    this.upstreamStatus = upstreamStatus;
  }
}

export async function tmdb(path, params = {}) {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  if (!TMDB_TOKEN) url.searchParams.set('api_key', TMDB_API_KEY);

  const headers = { accept: 'application/json' };
  if (TMDB_TOKEN) headers.Authorization = `Bearer ${TMDB_TOKEN}`;

  let response;
  let text;
  try {
    response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    text = await response.text();
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError';
    throw new TmdbError(502, timedOut ? 'TMDB request timed out' : 'TMDB request failed');
  }

  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (response.ok) throw new TmdbError(502, 'TMDB returned invalid JSON');
    }
  }

  if (!response.ok) {
    throw new TmdbError(response.status, data?.status_message || response.statusText || 'TMDB request failed');
  }
  return data;
}

// Keep every raw TMDB field, but add stable cross-type names for basic information.
export function decorate(item, type) {
  return {
    ...item,
    type,
    title: item.title ?? item.name ?? null,
    date: item.release_date || item.first_air_date || null,
    overview: item.overview ?? '',
    vote_average: item.vote_average ?? null,
    vote_count: item.vote_count ?? 0,
    posterUrl: item.poster_path ? `${IMAGE_BASE_URL}/w500${item.poster_path}` : null,
    backdropUrl: item.backdrop_path ? `${IMAGE_BASE_URL}/w1280${item.backdrop_path}` : null,
  };
}

export function parseLanguage(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[a-z]{2}(-[A-Z]{2})?$/.test(value)) {
    throw new HttpError(400, 'language must look like "en" or "en-US"');
  }
  return value;
}

export function sendError(res, err) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err instanceof TmdbError) {
    console.error(`TMDB request failed (${err.upstreamStatus}): ${err.message}`);
    const notFound = err.upstreamStatus === 404;
    return res.status(notFound ? 404 : 502).json({
      error: notFound ? 'Not found' : 'TMDB request failed',
    });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  if (err?.code === 'ERR_SQLITE_ERROR' && (err.errcode & 0xff) === 19) {
    return res.status(400).json({ error: 'Data constraint violated' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
}
