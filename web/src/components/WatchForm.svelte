<script>
  import { onDestroy, untrack } from 'svelte';
  import { createWatch, searchTitles } from '../lib/api.js';
  import { session, upsertWatch } from '../lib/state.svelte.js';
  import {
    STATE_LIST,
    formatRating,
    initials,
    todayLocalDate,
  } from '../lib/format.js';
  import Stars from './Stars.svelte';

  let { initialMedia = null, onclose, oncreated } = $props();

  let dialogEl = $state(null);
  let searchInput = $state(null);
  let step = $state(untrack(() => (initialMedia ? 'details' : 'search')));
  let selected = $state(untrack(() => initialMedia));

  // Search state
  let query = $state('');
  let results = $state([]);
  let searchPage = $state(1);
  let totalPages = $state(1);
  let searching = $state(false);
  let searched = $state(false);
  let searchError = $state('');
  let searchTimer;
  let abortController;
  let searchSeq = 0;

  // Form state
  let status = $state('planned');
  let date = $state(todayLocalDate());
  let earlierPlanned = $state('');
  let earlierStarted = $state('');
  let participantIds = $state([]);
  let rating = $state(null);
  let notes = $state('');
  let saving = $state(false);
  let formError = $state('');

  const otherUsers = $derived(session.users.filter((user) => user.id !== session.user.id));
  const dateLabel = $derived(
    status === 'planned'
      ? 'Date planned'
      : status === 'in_progress'
        ? 'Date started'
        : status === 'finished'
          ? 'Date finished'
          : 'Date dropped',
  );

  $effect(() => {
    if (dialogEl && !dialogEl.open) {
      dialogEl.showModal();
      if (step === 'search') searchInput?.focus();
    }
  });

  onDestroy(() => {
    clearTimeout(searchTimer);
    abortController?.abort();
  });

  function requestClose() {
    if (dialogEl?.open) dialogEl.close();
    else onclose();
  }

  function scheduleSearch() {
    clearTimeout(searchTimer);
    searchError = '';
    const text = query.trim();
    if (!text) {
      abortController?.abort();
      searchSeq += 1;
      results = [];
      searched = false;
      searching = false;
      totalPages = 1;
      searchPage = 1;
      return;
    }
    searchTimer = setTimeout(() => runSearch(text, 1, false), 300);
  }

  async function runSearch(text, page, append) {
    abortController?.abort();
    abortController = new AbortController();
    const seq = ++searchSeq;
    searching = true;
    searchError = '';
    try {
      const data = await searchTitles(text, { page, signal: abortController.signal });
      if (seq !== searchSeq) return;
      results = append ? [...results, ...data.results] : data.results;
      searchPage = data.page ?? page;
      totalPages = data.total_pages ?? 1;
      searched = true;
    } catch (error) {
      if (error?.name === 'AbortError' || seq !== searchSeq) return;
      searchError = error.message;
      searched = true;
    } finally {
      if (seq === searchSeq) searching = false;
    }
  }

  function loadMore() {
    const text = query.trim();
    if (text && !searching) runSearch(text, searchPage + 1, true);
  }

  function choose(item) {
    selected = item;
    formError = '';
    step = 'details';
  }

  function backToSearch() {
    selected = null;
    formError = '';
    step = 'search';
  }

  function toggleParticipant(userId, checked) {
    participantIds = checked
      ? [...participantIds, userId]
      : participantIds.filter((id) => id !== userId);
  }

  async function submit(event) {
    event.preventDefault();
    if (saving || !selected) return;
    saving = true;
    formError = '';

    const dates = {};
    if (status === 'in_progress' && earlierPlanned) {
      dates.planned = earlierPlanned;
    }
    if (status === 'finished' || status === 'dropped') {
      if (earlierPlanned) dates.planned = earlierPlanned;
      if (earlierStarted) dates.inProgress = earlierStarted;
    }

    const body = {
      type: selected.type,
      id: selected.id,
      state: status,
      date,
      participants: participantIds,
      rating,
      notes: notes.trim() === '' ? null : notes,
    };
    if (Object.keys(dates).length > 0) body.dates = dates;

    try {
      const data = await createWatch(body);
      upsertWatch(data.watch);
      oncreated(data.watch);
    } catch (error) {
      formError = error.message;
    } finally {
      saving = false;
    }
  }
</script>

<dialog class="modal watch-form-modal" bind:this={dialogEl} onclose={onclose}>
  <div class="modal-card">
    <header class="modal-head">
      <h2>{step === 'search' ? 'Add a watch' : initialMedia ? 'Add to history' : 'New watch'}</h2>
      <button class="icon-btn" type="button" aria-label="Close" onclick={requestClose}>×</button>
    </header>

    <div class="modal-body">
      {#if step === 'search'}
        <div class="search-box">
          <input
            type="search"
            placeholder="Search movies and TV shows…"
            aria-label="Search movies and TV shows"
            autocomplete="off"
            bind:this={searchInput}
            bind:value={query}
            oninput={scheduleSearch}
          />
        </div>

        {#if searchError}
          <div class="alert error" role="alert">{searchError}</div>
        {/if}

        {#if !query.trim() && !searched}
          <div class="search-prompt">
            <span class="prompt-icon" aria-hidden="true">⌕</span>
            <p>Search by title to find the movie or TV show you want to add.</p>
          </div>
        {:else if searching && results.length === 0}
          <div class="search-loading">
            <span class="spinner"></span>
            <span>Searching TMDB…</span>
          </div>
        {:else if searched && !searching && results.length === 0}
          <div class="search-prompt">
            <p>No movies or TV shows matched “{query.trim()}”. Try another title.</p>
          </div>
        {/if}

        {#if results.length > 0}
          <div class="search-results {searching ? 'dimmed' : ''}">
            {#each results as item (`${item.type}:${item.id}`)}
              <button type="button" class="search-result" onclick={() => choose(item)}>
                <div class="poster-frame sm">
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
                <div class="result-info">
                  <div class="result-title">{item.title}</div>
                  <div class="result-meta">
                    <span class="badge type-badge">{item.type === 'tv' ? 'TV' : 'Movie'}</span>
                    {#if item.date}<span>{item.date.slice(0, 4)}</span>{/if}
                    {#if item.vote_average != null}
                      <span class="result-rating">★ {formatRating(item.vote_average)}</span>
                    {/if}
                  </div>
                  {#if item.overview}
                    <p class="result-overview">{item.overview}</p>
                  {/if}
                </div>
              </button>
            {/each}
          </div>

          {#if searchPage < totalPages}
            <div class="load-more">
              <button class="btn ghost small" type="button" onclick={loadMore} disabled={searching}>
                {#if searching}<span class="spinner"></span>{/if}
                {searching ? 'Loading…' : 'Load more results'}
              </button>
            </div>
          {/if}
        {/if}
      {:else if selected}
        <form class="details-form" onsubmit={submit}>
          {#if !initialMedia}
            <button class="link-btn back-link" type="button" onclick={backToSearch}>
              ← Back to search
            </button>
          {/if}

          <div class="selected-media">
            <div class="poster-frame md">
              <span class="poster-fallback">{selected.type === 'tv' ? 'TV' : 'Movie'}</span>
              {#if selected.posterUrl}
                <img
                  src={selected.posterUrl}
                  alt=""
                  onerror={(event) => (event.currentTarget.style.display = 'none')}
                />
              {/if}
            </div>
            <div class="selected-info">
              <h3>{selected.title}</h3>
              <div class="selected-meta">
                <span class="badge type-badge">{selected.type === 'tv' ? 'TV' : 'Movie'}</span>
                {#if selected.date}<span>{selected.date.slice(0, 4)}</span>{/if}
                {#if selected.vote_average != null}
                  <span class="result-rating">★ {formatRating(selected.vote_average)} TMDB</span>
                {/if}
              </div>
              {#if selected.overview}
                <p class="selected-overview">{selected.overview}</p>
              {/if}
            </div>
          </div>

          {#if formError}
            <p class="form-error" role="alert">{formError}</p>
          {/if}

          <div class="field">
            <span class="field-label">State</span>
            <div class="segmented" role="group" aria-label="State">
              {#each STATE_LIST as state (state.value)}
                <button
                  type="button"
                  class={status === state.value ? 'active' : ''}
                  aria-pressed={status === state.value}
                  onclick={() => (status = state.value)}
                >
                  {state.label}
                </button>
              {/each}
            </div>
          </div>

          <div class="form-row">
            <label class="field">
              <span class="field-label">{dateLabel}</span>
              <input type="date" required bind:value={date} />
            </label>
          </div>

          {#if status !== 'planned'}
            <details class="earlier-dates">
              <summary>Earlier dates <span class="muted">optional</span></summary>
              <div class="earlier-body">
                <div class="form-row">
                  <label class="field">
                    <span class="field-label">Planned date</span>
                    <input type="date" bind:value={earlierPlanned} />
                  </label>
                  {#if status === 'finished' || status === 'dropped'}
                    <label class="field">
                      <span class="field-label">Started date</span>
                      <input type="date" bind:value={earlierStarted} />
                    </label>
                  {/if}
                </div>
                <p class="hint">
                  {#if status === 'in_progress'}
                    Leave blank if you never planned it.
                  {:else}
                    Leave blank if unknown. If no earlier date is given, planned is set to the same
                    date as above.
                  {/if}
                </p>
              </div>
            </details>
          {/if}

          <fieldset class="watchers-fieldset">
            <legend class="field-label">Watched with</legend>
            {#if otherUsers.length === 0}
              <p class="hint">No other household users have signed in yet.</p>
            {:else}
              <div class="watcher-list">
                {#each otherUsers as user (user.id)}
                  <label class="check-chip {participantIds.includes(user.id) ? 'checked' : ''}">
                    <input
                      type="checkbox"
                      checked={participantIds.includes(user.id)}
                      onchange={(event) => toggleParticipant(user.id, event.currentTarget.checked)}
                    />
                    <span class="avatar tiny">{initials(user.displayName)}</span>
                    <span>{user.displayName}</span>
                  </label>
                {/each}
              </div>
            {/if}
          </fieldset>

          <div class="field">
            <span class="field-label">Your rating <span class="muted">(optional)</span></span>
            <Stars value={rating} onchange={(value) => (rating = value)} />
          </div>

          <label class="field">
            <span class="field-label">Your notes <span class="muted">(optional)</span></span>
            <textarea
              rows="3"
              maxlength="20000"
              bind:value={notes}
              placeholder="What did you think?"
            ></textarea>
          </label>

          <div class="form-actions">
            <button class="btn ghost" type="button" onclick={requestClose} disabled={saving}>
              Cancel
            </button>
            <button class="btn primary" type="submit" disabled={saving}>
              {#if saving}<span class="spinner"></span>{/if}
              {saving ? 'Saving…' : 'Add to history'}
            </button>
          </div>
        </form>
      {/if}
    </div>
  </div>
</dialog>

<style>
  .search-box {
    margin-bottom: 14px;
  }

  .search-box input {
    min-height: 46px;
    padding: 11px 14px;
    font-size: 1rem;
  }

  .search-prompt {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 34px 18px;
    color: var(--muted);
    text-align: center;
  }

  .search-prompt p {
    max-width: 360px;
    margin: 0;
  }

  .prompt-icon {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--accent);
    font-size: 1.5rem;
  }

  .search-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 32px 12px;
    color: var(--muted);
  }

  .search-results {
    display: flex;
    flex-direction: column;
    gap: 7px;
    transition: opacity 0.15s ease;
  }

  .search-results.dimmed {
    opacity: 0.55;
  }

  .search-result {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    width: 100%;
    padding: 9px 10px;
    border: 1px solid var(--border-soft);
    border-radius: 12px;
    background: rgba(11, 14, 20, 0.35);
    color: inherit;
    text-align: left;
    transition: border-color 0.15s ease, background 0.15s ease;
  }

  .search-result:hover {
    border-color: rgba(245, 185, 66, 0.35);
    background: rgba(245, 185, 66, 0.06);
  }

  .result-info {
    min-width: 0;
    flex: 1;
  }

  .result-title {
    margin-bottom: 3px;
    font-weight: 700;
    line-height: 1.3;
  }

  .result-meta,
  .selected-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 9px;
    color: var(--muted);
    font-size: 0.79rem;
  }

  .result-rating {
    color: var(--accent);
    font-weight: 700;
    white-space: nowrap;
  }

  .result-overview {
    display: -webkit-box;
    margin: 5px 0 0;
    overflow: hidden;
    color: var(--muted);
    font-size: 0.81rem;
    line-height: 1.4;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .load-more {
    display: flex;
    justify-content: center;
    margin-top: 12px;
  }

  .details-form {
    display: flex;
    flex-direction: column;
    gap: 15px;
  }

  .back-link {
    align-self: flex-start;
  }

  .selected-media {
    display: flex;
    align-items: flex-start;
    gap: 13px;
    padding: 11px;
    border: 1px solid var(--border-soft);
    border-radius: 13px;
    background: rgba(11, 14, 20, 0.35);
  }

  .selected-info {
    min-width: 0;
  }

  .selected-info h3 {
    margin: 0 0 5px;
    font-size: 1.04rem;
  }

  .selected-overview {
    display: -webkit-box;
    margin: 6px 0 0;
    overflow: hidden;
    color: var(--muted);
    font-size: 0.83rem;
    line-height: 1.42;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
  }

  .segmented {
    align-self: flex-start;
  }

  .earlier-dates {
    border: 1px solid var(--border-soft);
    border-radius: 12px;
    background: rgba(11, 14, 20, 0.28);
  }

  .earlier-dates summary {
    padding: 10px 12px;
    color: var(--muted);
    font-size: 0.85rem;
    font-weight: 650;
    cursor: pointer;
    user-select: none;
  }

  .earlier-dates summary .muted {
    margin-left: 3px;
    font-weight: 500;
  }

  .earlier-body {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 0 12px 12px;
  }

  .watchers-fieldset {
    margin: 0;
    padding: 0;
    border: 0;
  }

  .watchers-fieldset legend {
    margin-bottom: 6px;
    padding: 0;
  }

  .watcher-list {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .check-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px 5px 7px;
    border: 1px solid var(--border-soft);
    border-radius: 999px;
    background: rgba(11, 14, 20, 0.32);
    color: var(--muted);
    font-size: 0.84rem;
    font-weight: 600;
    cursor: pointer;
    user-select: none;
    transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
  }

  .check-chip:hover {
    border-color: var(--border);
    color: var(--text);
  }

  .check-chip.checked {
    border-color: rgba(245, 185, 66, 0.4);
    background: rgba(245, 185, 66, 0.1);
    color: var(--text);
  }

  .check-chip input {
    width: 14px;
    height: 14px;
    margin: 0;
    accent-color: var(--accent);
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 9px;
    padding-top: 3px;
  }

  @media (max-width: 600px) {
    .details-form {
      gap: 13px;
    }

    .details-form .segmented {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
      align-self: stretch;
      width: 100%;
      padding: 4px;
      border-radius: 12px;
    }

    .details-form .segmented button {
      width: 100%;
      min-height: 38px;
      padding: 8px 10px;
      white-space: nowrap;
    }

    .search-result {
      min-height: 64px;
      padding: 10px;
      gap: 11px;
    }

    .selected-media {
      gap: 11px;
      padding: 10px;
    }

    .selected-media :global(.poster-frame.md) {
      width: 56px;
    }

    .earlier-dates summary {
      display: flex;
      align-items: center;
      min-height: 42px;
      padding: 12px;
    }

    .check-chip {
      min-height: 38px;
      padding: 7px 11px 7px 9px;
    }

    .check-chip input {
      width: 16px;
      height: 16px;
    }

    .form-actions {
      position: sticky;
      bottom: -20px;
      z-index: 3;
      margin: 2px -16px -20px;
      padding: 11px 16px calc(11px + env(safe-area-inset-bottom));
      background: rgba(15, 21, 32, 0.97);
      border-top: 1px solid var(--border-soft);
      box-shadow: 0 -10px 24px rgba(0, 0, 0, 0.22);
    }

    .form-actions .btn {
      flex: 1;
      min-height: 42px;
    }
  }
</style>
