import { getRecommendations, getUsers, getWatches } from './api.js';
import { clearCatalogCache } from './catalog.js';

function emptyRecs() {
  return {
    initialized: false,
    scope: 'individual',
    selectedIds: [],
    results: null,
    skippedSeeds: [],
    ignoredUnrated: [],
    loading: false,
    error: '',
    stale: false,
  };
}

export const session = $state({
  user: null,
  watches: [],
  watchesLoaded: false,
  watchesLoading: false,
  watchesError: '',
  users: [],
  recs: emptyRecs(),
});

export function resetSession() {
  session.user = null;
  session.watches = [];
  session.watchesLoaded = false;
  session.watchesLoading = false;
  session.watchesError = '';
  session.users = [];
  session.recs = emptyRecs();
  clearCatalogCache();
}

export async function loadWatchData() {
  if (session.watchesLoading) return;
  session.watchesLoading = true;
  session.watchesError = '';
  try {
    const [watchData, userData] = await Promise.all([getWatches(), getUsers()]);
    if (!session.user) return;
    session.watches = watchData.watches;
    session.users = userData.users;
    session.watchesLoaded = true;
  } catch (error) {
    if (session.user) session.watchesError = error.message;
  } finally {
    session.watchesLoading = false;
  }
}

export function upsertWatch(watch) {
  const index = session.watches.findIndex((item) => item.id === watch.id);
  if (index >= 0) {
    session.watches[index] = watch;
  } else {
    session.watches = [watch, ...session.watches];
  }
}

export function removeWatchFromStore(watchId) {
  session.watches = session.watches.filter((item) => item.id !== watchId);
  session.recs.selectedIds = session.recs.selectedIds.filter((id) => id !== watchId);
}

export async function runRecommendations() {
  const recs = session.recs;
  if (recs.loading) return;
  recs.loading = true;
  recs.error = '';
  try {
    const data = await getRecommendations({
      scope: recs.scope,
      watchIds: [...recs.selectedIds],
      limit: 20,
    });
    if (session.recs !== recs) return;
    recs.results = data.recommendations ?? [];
    recs.skippedSeeds = data.skippedSeeds ?? [];
    recs.ignoredUnrated = data.ignoredUnrated ?? [];
    recs.stale = false;
  } catch (error) {
    if (session.recs === recs) recs.error = error.message;
  } finally {
    if (session.recs === recs) recs.loading = false;
  }
}
