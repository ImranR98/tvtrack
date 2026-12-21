import { api } from './api.js';
import { mediaKey } from './format.js';

const cache = new Map();

function cached(key, loader) {
  if (!cache.has(key)) {
    const promise = loader().catch((error) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, promise);
  }
  return cache.get(key);
}

export function loadTitle(type, id) {
  return cached(`title:${type}:${id}`, () => api(`/api/${type}/${id}`));
}

export function loadSeason(tvId, seasonNumber) {
  return cached(`season:${tvId}:${seasonNumber}`, () =>
    api(`/api/tv/${tvId}/season/${seasonNumber}`),
  );
}

export function clearCatalogCache() {
  cache.clear();
}

export function stillUrl(path) {
  return path ? `https://image.tmdb.org/t/p/w300${path}` : null;
}

export async function hydrateWatches(watches, onResult, concurrency = 6) {
  const unique = new Map();
  for (const watch of watches) {
    const key = mediaKey(watch.media.type, watch.media.id);
    if (!unique.has(key)) unique.set(key, { key, media: watch.media });
  }

  const queue = [...unique.values()];
  let index = 0;

  async function worker() {
    while (index < queue.length) {
      const job = queue[index];
      index += 1;
      try {
        onResult(job.key, await loadTitle(job.media.type, job.media.id), null);
      } catch (error) {
        onResult(job.key, null, error);
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()),
  );
}
