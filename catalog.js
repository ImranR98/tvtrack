import express from 'express';
import { tmdb, decorate, parseLanguage, HttpError } from './tmdb.js';

const router = express.Router();

function parseInteger(value, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new HttpError(400, `${name} must be an integer`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  }
  return number;
}

function requiredString(value, name, maxLength) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `${name} is required`);
  }
  const result = value.trim();
  if (result.length > maxLength) {
    throw new HttpError(400, `${name} must be at most ${maxLength} characters`);
  }
  return result;
}

function passthroughParams(query) {
  const params = {};
  const language = parseLanguage(query.language);
  if (language) params.language = language;

  if (query.append_to_response !== undefined) {
    if (
      typeof query.append_to_response !== 'string' ||
      query.append_to_response.trim() === '' ||
      query.append_to_response.length > 1000
    ) {
      throw new HttpError(400, 'append_to_response must be a non-empty string');
    }
    params.append_to_response = query.append_to_response.trim();
  }
  return params;
}

router.get('/search', async (req, res) => {
  const q = requiredString(req.query.q, 'q', 200);
  const page = req.query.page === undefined
    ? 1
    : parseInteger(req.query.page, 'page', { min: 1, max: 500 });
  const language = parseLanguage(req.query.language);

  const data = await tmdb('/search/multi', { query: q, page, language, include_adult: false });
  const results = Array.isArray(data.results) ? data.results : [];

  res.json({
    ...data,
    results: results
      .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
      .map((item) => decorate(item, item.media_type)),
  });
});

router.get('/movie/:id', async (req, res) => {
  const id = parseInteger(req.params.id, 'id', { min: 1 });
  const data = await tmdb(`/movie/${id}`, passthroughParams(req.query));
  res.json(decorate(data, 'movie'));
});

router.get('/tv/:id', async (req, res) => {
  const id = parseInteger(req.params.id, 'id', { min: 1 });
  const data = await tmdb(`/tv/${id}`, passthroughParams(req.query));
  res.json(decorate(data, 'tv'));
});

router.get('/tv/:id/season/:seasonNumber', async (req, res) => {
  const id = parseInteger(req.params.id, 'id', { min: 1 });
  const seasonNumber = parseInteger(req.params.seasonNumber, 'seasonNumber', { min: 0 });
  const data = await tmdb(`/tv/${id}/season/${seasonNumber}`, passthroughParams(req.query));
  res.json(data);
});

export default router;
