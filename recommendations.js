import { tmdb, decorate, parseLanguage, HttpError, TmdbError } from './tmdb.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const BATCH_SIZE = 10;

export async function getRecommendations(seeds, { limit = DEFAULT_LIMIT, language } = {}) {
  if (!Array.isArray(seeds)) {
    throw new HttpError(400, 'seeds must be an array');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new HttpError(400, `limit must be an integer between 1 and ${MAX_LIMIT}`);
  }
  const parsedLanguage = parseLanguage(language);

  const uniqueSeeds = new Map();
  for (const [index, item] of seeds.entries()) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new HttpError(400, `seeds[${index}] must be an object`);
    }
    if (item.type !== 'movie' && item.type !== 'tv') {
      throw new HttpError(400, `seeds[${index}].type must be "movie" or "tv"`);
    }
    if (!Number.isInteger(item.id) || item.id <= 0) {
      throw new HttpError(400, `seeds[${index}].id must be a positive integer`);
    }
    if (
      typeof item.rating !== 'number' ||
      !Number.isFinite(item.rating) ||
      item.rating < 1 ||
      item.rating > 10
    ) {
      throw new HttpError(400, `seeds[${index}].rating must be a number between 1 and 10`);
    }
    uniqueSeeds.set(`${item.type}:${item.id}`, {
      type: item.type,
      id: item.id,
      rating: item.rating,
    });
  }

  const allSeeds = [...uniqueSeeds.values()];
  if (!allSeeds.some((seed) => seed.rating > 5)) {
    return { recommendations: [], skippedSeeds: [] };
  }

  const seedKeys = new Set(allSeeds.map((seed) => `${seed.type}:${seed.id}`));
  const activeSeeds = allSeeds
    .filter((seed) => seed.rating !== 5)
    .map((seed) => ({ ...seed, weight: seed.rating - 5 }));

  const candidates = new Map();
  const skippedSeeds = [];
  let succeeded = 0;
  let upstreamFailure = false;

  for (let start = 0; start < activeSeeds.length; start += BATCH_SIZE) {
    const batch = activeSeeds.slice(start, start + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(async (seed) => ({
        seed,
        data: await tmdb(`/${seed.type}/${seed.id}/recommendations`, {
          page: 1,
          language: parsedLanguage,
        }),
      })),
    );

    for (const [offset, outcome] of settled.entries()) {
      const { type, id } = batch[offset];
      if (outcome.status === 'rejected') {
        const err = outcome.reason;
        const notFound = err instanceof TmdbError && err.upstreamStatus === 404;
        if (!notFound) upstreamFailure = true;
        console.error(`Seed ${type}:${id} skipped: ${err?.message || err}`);
        skippedSeeds.push({
          type,
          id,
          reason: notFound ? 'not found' : 'TMDB request failed',
        });
        continue;
      }

      succeeded += 1;
      const { seed, data } = outcome.value;
      const items = Array.isArray(data.results) ? data.results : [];

      for (const [rank, item] of items.entries()) {
        if (!Number.isInteger(item?.id)) continue;
        const key = `${seed.type}:${item.id}`;
        if (seedKeys.has(key)) continue;

        let candidate = candidates.get(key);
        if (!candidate) {
          candidate = { item, type: seed.type, score: 0, bestRank: Infinity };
          candidates.set(key, candidate);
        }
        candidate.score += seed.weight;
        if (seed.weight > 0) {
          candidate.bestRank = Math.min(candidate.bestRank, rank);
        }
      }
    }
  }

  if (succeeded === 0 && upstreamFailure) {
    throw new HttpError(502, 'TMDB request failed');
  }

  const recommendations = [...candidates.values()]
    .filter((candidate) => candidate.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.bestRank - b.bestRank ||
        (b.item.vote_average ?? 0) - (a.item.vote_average ?? 0) ||
        (b.item.vote_count ?? 0) - (a.item.vote_count ?? 0),
    )
    .slice(0, limit)
    .map((candidate) => ({
      ...decorate(candidate.item, candidate.type),
      score: Number(candidate.score.toFixed(4)),
    }));

  return { recommendations, skippedSeeds };
}
