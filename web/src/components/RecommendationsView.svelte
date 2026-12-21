<script>
  import { onMount } from 'svelte';
  import { hydrateWatches } from '../lib/catalog.js';
  import {
    loadWatchData,
    runRecommendations,
    session,
  } from '../lib/state.svelte.js';
  import {
    STATE_MAP,
    formatRating,
    mediaKey,
    sortByActivity,
  } from '../lib/format.js';
  import WatchForm from './WatchForm.svelte';

  const recs = session.recs;

  let sourcesOpen = $state(false);
  let addMedia = $state(null);
  let mediaMap = $state({});

  function ratedParticipants(watch, scope, userId) {
    if (scope === 'shared') {
      return watch.participants.filter((participant) => participant.rating != null);
    }
    return watch.participants.filter(
      (participant) => participant.userId === userId && participant.rating != null,
    );
  }

  function scopeRating(watch, scope, userId) {
    const ratings = ratedParticipants(watch, scope, userId);
    if (ratings.length === 0) return null;
    return ratings.reduce((sum, participant) => sum + participant.rating, 0) / ratings.length;
  }

  const eligible = $derived(
    sortByActivity(
      session.watches.filter(
        (watch) => recs.scope === 'individual' || watch.participants.length > 1,
      ),
    ),
  );
  const ratedEligibleIds = $derived(
    eligible
      .filter((watch) => scopeRating(watch, recs.scope, session.user.id) != null)
      .map((watch) => watch.id),
  );
  const eligibleRatedSet = $derived(new Set(ratedEligibleIds));
  const selectedCount = $derived(
    recs.selectedIds.filter((id) => eligibleRatedSet.has(id)).length,
  );
  const unratedCount = $derived(
    eligible.filter((watch) => scopeRating(watch, recs.scope, session.user.id) == null).length,
  );
  const inHistoryKeys = $derived(
    new Set(session.watches.map((watch) => mediaKey(watch.media.type, watch.media.id))),
  );

  onMount(() => {
    if (!session.watchesLoaded) loadWatchData();
  });

  // Hydrate the watch references used by the source picker.
  $effect(() => {
    if (!session.watchesLoaded) return;
    hydrateWatches(eligible, (key, data, error) => {
      if (data) {
        if (mediaMap[key]?.data !== data) mediaMap[key] = { data };
      } else if (mediaMap[key]?.error !== (error?.message || 'Details unavailable')) {
        mediaMap[key] = { error: error?.message || 'Details unavailable' };
      }
    });
  });

  // Initialize defaults and fetch once on the first visit.
  $effect(() => {
    if (!session.watchesLoaded || recs.initialized) return;
    recs.initialized = true;
    recs.scope = 'individual';
    recs.selectedIds = defaultSelected('individual');
    if (recs.selectedIds.length > 0) {
      runRecommendations();
    } else {
      recs.results = [];
      recs.skippedSeeds = [];
      recs.ignoredUnrated = [];
      recs.error = '';
      recs.stale = false;
    }
  });

  // Drop selections that no longer exist or are no longer rated/in scope.
  $effect(() => {
    if (!session.watchesLoaded || !recs.initialized) return;
    const next = recs.selectedIds.filter((id) => eligibleRatedSet.has(id));
    if (next.length !== recs.selectedIds.length) {
      recs.selectedIds = next;
      recs.stale = true;
    }
  });

  function defaultSelected(scope) {
    return sortByActivity(
      session.watches.filter(
        (watch) =>
          (scope === 'individual' || watch.participants.length > 1) &&
          scopeRating(watch, scope, session.user.id) != null,
      ),
    ).map((watch) => watch.id);
  }

  function changeScope(scope) {
    if (recs.scope === scope) return;
    recs.scope = scope;
    recs.selectedIds = defaultSelected(scope);
    recs.stale = true;
  }

  function toggleSelected(id) {
    if (!eligibleRatedSet.has(id)) return;
    recs.selectedIds = recs.selectedIds.includes(id)
      ? recs.selectedIds.filter((item) => item !== id)
      : [...recs.selectedIds, id];
    recs.stale = true;
  }

  function selectAll() {
    recs.selectedIds = [...ratedEligibleIds];
    recs.stale = true;
  }

  function selectNone() {
    recs.selectedIds = [];
    recs.stale = true;
  }

  function runRecs() {
    if (recs.loading) return;
    const valid = recs.selectedIds.filter((id) => eligibleRatedSet.has(id));
    if (valid.length !== recs.selectedIds.length) recs.selectedIds = valid;
    if (valid.length === 0) return;
    runRecommendations();
  }

  function handleCreated(watch) {
    addMedia = null;
    const inScope = recs.scope === 'individual' || watch.participants.length > 1;
    if (
      inScope &&
      scopeRating(watch, recs.scope, session.user.id) != null &&
      !recs.selectedIds.includes(watch.id)
    ) {
      recs.selectedIds = [...recs.selectedIds, watch.id];
      recs.stale = true;
    }
  }

  function skippedText(seeds) {
    return seeds
      .map((seed) => `${seed.type === 'tv' ? 'TV' : 'Movie'} #${seed.id} (${seed.reason})`)
      .join(', ');
  }
</script>

<section class="page">
  <div class="container">
    <header class="page-head">
      <div>
        <h1>What to watch next</h1>
        <p>Recommendations built from the watches you choose and how highly you rated them.</p>
      </div>
    </header>

    {#if !session.watchesLoaded && session.watchesLoading}
      <div class="recs-loading">
        <span class="spinner lg"></span>
        <span>Loading your watches…</span>
      </div>
    {:else if !session.watchesLoaded && session.watchesError}
      <div class="alert error load-error" role="alert">
        <span>{session.watchesError}</span>
        <button class="btn ghost small" type="button" onclick={() => loadWatchData()}>Retry</button>
      </div>
    {:else}
      <section class="rec-controls">
        <div class="controls-row">
          <div class="segmented" role="group" aria-label="Which watches to use">
            <button
              type="button"
              class={recs.scope === 'individual' ? 'active' : ''}
              aria-pressed={recs.scope === 'individual'}
              onclick={() => changeScope('individual')}
            >
              Just me
            </button>
            <button
              type="button"
              class={recs.scope === 'shared' ? 'active' : ''}
              aria-pressed={recs.scope === 'shared'}
              onclick={() => changeScope('shared')}
            >
              Shared watches
            </button>
          </div>

          <button
            type="button"
            class="btn ghost small sources-toggle"
            aria-expanded={sourcesOpen}
            onclick={() => (sourcesOpen = !sourcesOpen)}
          >
            Using {selectedCount} of {ratedEligibleIds.length} rated
            <span aria-hidden="true">{sourcesOpen ? '▴' : '▾'}</span>
          </button>
        </div>

        {#if sourcesOpen}
          <div class="sources-panel">
            <div class="sources-head">
              <span class="sources-label">
                {recs.scope === 'shared' ? 'Shared watches' : 'Your watches'}
              </span>
              <div class="sources-actions">
                <button
                  class="link-btn"
                  type="button"
                  onclick={selectAll}
                  disabled={ratedEligibleIds.length === 0 || selectedCount === ratedEligibleIds.length}
                >
                  Select all
                </button>
                <button
                  class="link-btn"
                  type="button"
                  onclick={selectNone}
                  disabled={selectedCount === 0}
                >
                  Select none
                </button>
              </div>
            </div>

            {#if eligible.length === 0}
              <p class="hint sources-empty">
                {recs.scope === 'shared'
                  ? 'No shared watches yet. Add someone to a watch to use shared items here.'
                  : 'No watches in your history yet.'}
              </p>
            {:else}
              <div class="source-list">
                {#each eligible as watch (watch.id)}
                  {const ratings = $derived(ratedParticipants(watch, recs.scope, session.user.id))}
                  {const rated = $derived(ratings.length > 0)}
                  {const key = $derived(mediaKey(watch.media.type, watch.media.id))}
                  {const detail = $derived(mediaMap[key]?.data)}
                  {const stateInfo = $derived(STATE_MAP[watch.state] ?? STATE_MAP.planned)}
                  <label class="source-row {!rated ? 'disabled' : ''} {rated && recs.selectedIds.includes(watch.id) ? 'selected' : ''}">
                    <input
                      type="checkbox"
                      checked={rated && recs.selectedIds.includes(watch.id)}
                      disabled={!rated}
                      onchange={() => toggleSelected(watch.id)}
                    />
                    <div class="poster-frame xs">
                      <span class="poster-fallback">{watch.media.type === 'tv' ? 'TV' : 'Movie'}</span>
                      {#if detail?.posterUrl}
                        <img
                          src={detail.posterUrl}
                          alt=""
                          loading="lazy"
                          onerror={(event) => (event.currentTarget.style.display = 'none')}
                        />
                      {/if}
                    </div>
                    <span class="source-title">
                      {detail?.title ??
                        (mediaMap[key]?.error
                          ? `${watch.media.type === 'tv' ? 'TV' : 'Movie'} #${watch.media.id}`
                          : 'Loading title…')}
                    </span>
                    <span class="source-meta">
                      <span class={`badge source-state state-${watch.state}`}>{stateInfo.label}</span>
                      <span class="source-rating {!rated ? 'unrated' : ''}">
                        {#if rated}
                          {#each ratings as participant, index (participant.userId)}
                            {#if index > 0}<span class="rating-sep"> · </span>{/if}
                            ★ {formatRating(participant.rating)}{#if recs.scope === 'shared'}<span class="rating-owner"
                                >{' '}{participant.userId === session.user.id ? 'You' : participant.displayName}</span
                              >{/if}
                          {/each}
                        {:else}
                          {recs.scope === 'shared' ? 'No ratings — ignored' : 'Unrated — ignored'}
                        {/if}
                      </span>
                    </span>
                  </label>
                {/each}
              </div>
            {/if}
          </div>
        {/if}

        {#if recs.scope === 'shared'}
          <p class="scope-note">
            Shared recommendations use the average of all participants’ ratings on each watch.
          </p>
        {/if}

        {#if unratedCount > 0}
          <p class="unrated-note">
            {#if recs.scope === 'shared'}
              {unratedCount} shared {unratedCount === 1 ? 'watch has' : 'watches have'} no ratings yet and
              will be ignored.
            {:else}
              {unratedCount} unrated {unratedCount === 1 ? 'watch is' : 'watches are'} ignored until rated.
            {/if}
          </p>
        {/if}

        <div class="controls-foot">
          <div class="run-info">
            {#if selectedCount === 0 && ratedEligibleIds.length > 0}
              <span class="muted">Select at least one rated watch to get recommendations.</span>
            {:else if recs.stale && recs.results}
              <span class="stale-note">Selection changed — update to refresh results.</span>
            {/if}
          </div>
          <button
            type="button"
            class="btn primary"
            onclick={runRecs}
            disabled={recs.loading || selectedCount === 0}
          >
            {#if recs.loading}<span class="spinner"></span>{/if}
            {recs.loading ? 'Finding…' : recs.results ? 'Update recommendations' : 'Get recommendations'}
          </button>
        </div>
      </section>

      {#if recs.error}
        <div class="alert error rec-error" role="alert">
          <span>{recs.error}</span>
          <button class="btn ghost small" type="button" onclick={runRecs} disabled={recs.loading}>
            Retry
          </button>
        </div>
      {/if}

      {#if recs.skippedSeeds?.length > 0}
        <div class="notice">
          Some selected titles could not be used: {skippedText(recs.skippedSeeds)}.
        </div>
      {/if}

      {#if !recs.initialized || (recs.loading && !recs.results)}
        <div class="rec-grid" aria-label="Loading recommendations">
          {#each Array(8) as _, index (index)}
            <div class="rec-skeleton">
              <div class="skeleton skeleton-poster"></div>
              <div class="skeleton" style="width: 72%; height: 16px;"></div>
              <div class="skeleton" style="width: 48%; height: 12px;"></div>
            </div>
          {/each}
        </div>
      {:else if recs.results?.length > 0}
        <div class="rec-grid {recs.stale || recs.loading ? 'stale' : ''}">
          {#each recs.results as item (`${item.type}:${item.id}`)}
            {const key = $derived(mediaKey(item.type, item.id))}
            {const known = $derived(inHistoryKeys.has(key))}
            <article class="rec-card">
              <div class="poster-frame">
                <span class="poster-fallback">{item.type === 'tv' ? 'TV' : 'Movie'}</span>
                {#if item.posterUrl}
                  <img
                    src={item.posterUrl}
                    alt=""
                    loading="lazy"
                    onerror={(event) => (event.currentTarget.style.display = 'none')}
                  />
                {/if}
              </div>
              <div class="rec-body">
                <div class="rec-badges">
                  <span class="badge type-badge">{item.type === 'tv' ? 'TV' : 'Movie'}</span>
                  {#if known}<span class="badge in-history">In history</span>{/if}
                </div>
                <h3>{item.title}</h3>
                <div class="rec-meta">
                  {#if item.date}<span>{item.date.slice(0, 4)}</span>{/if}
                  {#if item.vote_average != null}
                    <span class="rec-rating">★ {formatRating(item.vote_average)}</span>
                  {/if}
                </div>
                {#if item.overview}
                  <p class="rec-overview">{item.overview}</p>
                {/if}
                <button
                  class="btn small rec-add"
                  type="button"
                  onclick={() => (addMedia = item)}
                >
                  <span aria-hidden="true">+</span> {known ? 'Add again' : 'Add to history'}
                </button>
              </div>
            </article>
          {/each}
        </div>
      {:else if recs.results}
        <div class="empty-state">
          {#if ratedEligibleIds.length === 0}
            <h3>Nothing to build on yet</h3>
            <p>
              {#if recs.scope === 'shared'}
                No shared watches have any ratings yet. Rate one — or have a co-watcher rate it — then
                come back for recommendations.
              {:else}
                Rate at least one watch in your history, then come back to get recommendations.
              {/if}
            </p>
            <a class="btn ghost" href="#/">Go to your history</a>
          {:else if selectedCount === 0}
            <h3>No items selected</h3>
            <p>Choose at least one rated watch above, then update your recommendations.</p>
          {:else}
            <h3>No recommendations found</h3>
            <p>
              TMDB did not return candidates for this selection. Try choosing different titles or
              rating a few more.
            </p>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
</section>

{#if addMedia}
  <WatchForm
    initialMedia={addMedia}
    onclose={() => (addMedia = null)}
    oncreated={handleCreated}
  />
{/if}

<style>
  .recs-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 60px 16px;
    color: var(--muted);
  }

  .rec-controls {
    display: flex;
    flex-direction: column;
    gap: 13px;
    margin-bottom: 20px;
    padding: 15px;
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    background: linear-gradient(135deg, rgba(26, 35, 51, 0.75), rgba(16, 22, 34, 0.82));
  }

  .controls-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .sources-toggle {
    border-color: var(--border);
  }

  .sources-panel {
    padding: 11px;
    border: 1px solid var(--border-soft);
    border-radius: 12px;
    background: rgba(7, 10, 16, 0.35);
  }

  .sources-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 8px;
  }

  .sources-label {
    color: var(--muted);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .sources-actions {
    display: flex;
    gap: 12px;
  }

  .sources-empty {
    padding: 6px 2px 2px;
  }

  .source-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 310px;
    overflow-y: auto;
    padding-right: 3px;
  }

  .source-row {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 42px;
    padding: 4px 7px;
    border: 1px solid transparent;
    border-radius: 9px;
    cursor: pointer;
    transition: background 0.12s ease, border-color 0.12s ease;
  }

  .source-row:hover {
    background: rgba(255, 255, 255, 0.035);
  }

  .source-row.selected {
    border-color: rgba(245, 185, 66, 0.16);
    background: rgba(245, 185, 66, 0.055);
  }

  .source-row.disabled {
    cursor: default;
    opacity: 0.58;
  }

  .source-row input {
    width: 15px;
    height: 15px;
    flex: 0 0 auto;
    margin: 0;
    accent-color: var(--accent);
  }

  .source-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 0.86rem;
    font-weight: 650;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .source-meta {
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    justify-content: flex-end;
    gap: 9px;
    min-width: 0;
    max-width: 62%;
  }

  .source-state {
    flex: 0 0 auto;
  }

  .source-rating {
    flex: 0 1 auto;
    min-width: 0;
    color: var(--accent);
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.35;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .rating-owner {
    color: var(--muted);
    font-size: 0.72rem;
    font-weight: 500;
  }

  .rating-sep {
    color: var(--muted-2);
  }

  .source-rating.unrated {
    color: var(--muted-2);
    font-size: 0.74rem;
    font-weight: 600;
  }

  .scope-note {
    margin: 0;
    color: var(--muted);
    font-size: 0.82rem;
  }

  .unrated-note {
    margin: 0;
    color: #e2c891;
    font-size: 0.82rem;
  }

  .controls-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .run-info {
    min-height: 20px;
    font-size: 0.82rem;
  }

  .stale-note {
    color: #e2c891;
    font-weight: 600;
  }

  .rec-error,
  .load-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 16px;
  }

  .rec-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 16px;
    transition: opacity 0.15s ease;
  }

  .rec-grid.stale {
    opacity: 0.55;
  }

  .rec-card {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    background: linear-gradient(160deg, rgba(26, 35, 51, 0.88), rgba(17, 23, 35, 0.92));
    transition: border-color 0.15s ease, transform 0.15s ease;
  }

  .rec-card:hover {
    border-color: rgba(245, 185, 66, 0.3);
    transform: translateY(-2px);
  }

  .rec-card :global(.poster-frame) {
    width: 100%;
    border: 0;
    border-bottom: 1px solid var(--border-soft);
    border-radius: 0;
  }

  .rec-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 6px;
    padding: 12px;
  }

  .rec-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .in-history {
    background: rgba(255, 255, 255, 0.07);
    color: var(--muted);
    font-weight: 650;
  }

  .rec-body h3 {
    margin: 0;
    font-size: 0.98rem;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .rec-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 9px;
    color: var(--muted);
    font-size: 0.79rem;
  }

  .rec-rating {
    color: var(--accent);
    font-weight: 700;
  }

  .rec-overview {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    color: var(--muted);
    font-size: 0.82rem;
    line-height: 1.45;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
  }

  .rec-add {
    align-self: flex-start;
    margin-top: auto;
  }

  .rec-skeleton {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 0 0 12px;
    overflow: hidden;
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    background: rgba(20, 26, 38, 0.5);
  }

  .skeleton-poster {
    width: 100%;
    aspect-ratio: 2 / 3;
    border-radius: 0;
    margin-bottom: 2px;
  }

  .rec-skeleton .skeleton:not(.skeleton-poster) {
    margin-left: 12px;
  }

  @media (max-width: 600px) {
    .rec-controls {
      gap: 11px;
      padding: 12px;
    }

    .controls-row {
      flex-direction: column;
      align-items: stretch;
      gap: 9px;
    }

    .controls-row .segmented {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
      width: 100%;
      padding: 4px;
      border-radius: 12px;
    }

    .controls-row .segmented button {
      width: 100%;
      min-height: 38px;
      padding: 8px 10px;
      white-space: nowrap;
    }

    .sources-toggle {
      width: 100%;
      min-height: 40px;
      justify-content: space-between;
      padding-left: 12px;
      padding-right: 12px;
    }

    .sources-panel {
      padding: 9px;
    }

    .source-list {
      max-height: min(48vh, 330px);
    }

    .source-row {
      display: grid;
      grid-template-columns: auto auto minmax(0, 1fr);
      grid-template-areas:
        "check poster title"
        "check poster meta";
      align-items: center;
      column-gap: 9px;
      row-gap: 4px;
      min-height: 56px;
      padding: 7px 8px;
    }

    .source-row input {
      grid-area: check;
      align-self: center;
      width: 18px;
      height: 18px;
    }

    .source-row :global(.poster-frame.xs) {
      grid-area: poster;
      align-self: start;
      width: 40px;
    }

    .source-title {
      grid-area: title;
      display: -webkit-box;
      overflow: hidden;
      font-size: 0.88rem;
      line-height: 1.3;
      text-overflow: clip;
      white-space: normal;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }

    .source-meta {
      grid-area: meta;
      justify-content: flex-start;
      flex-wrap: wrap;
      gap: 4px 9px;
      max-width: none;
      width: 100%;
    }

    .source-state {
      display: inline-flex;
    }

    .source-rating {
      font-size: 0.78rem;
      text-align: left;
    }

    .source-rating.unrated {
      font-size: 0.73rem;
    }

    .controls-foot {
      flex-direction: column;
      align-items: stretch;
      gap: 8px;
    }

    .run-info {
      min-height: 0;
    }

    .controls-foot .btn.primary {
      width: 100%;
      min-height: 42px;
    }

    .rec-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 11px;
    }

    .rec-body {
      gap: 7px;
      padding: 10px;
    }

    .rec-overview {
      -webkit-line-clamp: 3;
    }

    .rec-add {
      width: 100%;
      min-height: 40px;
    }
  }

  @media (max-width: 359px) {
    .rec-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
