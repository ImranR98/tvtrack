<script>
  import { onMount } from 'svelte';
  import {
    addWatchParticipants,
    deleteWatch,
    getWatch,
    patchMyWatchData,
    patchWatchDates,
    removeWatchParticipant,
    updateWatchState,
  } from '../lib/api.js';
  import { loadSeason, loadTitle, stillUrl } from '../lib/catalog.js';
  import { removeWatchFromStore, session, upsertWatch } from '../lib/state.svelte.js';
  import {
    DATE_FIELDS,
    STATE_LIST,
    STATE_MAP,
    formatDate,
    formatRating,
    formatRuntime,
    initials,
    ownParticipant,
    todayLocalDate,
  } from '../lib/format.js';
  import Stars from './Stars.svelte';

  let { watchId, onclose } = $props();

  let dialogEl = $state(null);
  let watch = $state(null);
  let loading = $state(true);
  let loadError = $state('');

  let media = $state(null);
  let mediaLoading = $state(false);
  let mediaError = $state('');
  let failedBackdrop = $state('');

  let statusState = $state('planned');
  let statusDate = $state('');
  let statusSaving = $state(false);
  let statusError = $state('');
  let statusMessage = $state('');

  let dateForm = $state({ planned: '', inProgress: '', finished: '', dropped: '' });
  let datesOpen = $state(false);
  let datesSaving = $state(false);
  let datesError = $state('');
  let datesMessage = $state('');

  let rating = $state(null);
  let notes = $state('');
  let meSaving = $state(false);
  let meError = $state('');
  let meMessage = $state('');

  let participantBusy = $state(null);
  let participantError = $state('');
  let participantRevision = $state(0);

  let confirmDelete = $state(false);
  let deleting = $state(false);
  let deleteError = $state('');

  let openSeason = $state(null);
  let seasonData = $state({});
  let seasonLoading = $state({});
  let seasonError = $state({});

  const typeLabel = $derived(watch?.media.type === 'tv' ? 'TV show' : 'Movie');
  const info = $derived(watch ? (STATE_MAP[watch.state] ?? STATE_MAP.planned) : null);
  const participantIds = $derived(
    new Set(watch ? watch.participants.map((participant) => participant.userId) : []),
  );
  const allUsers = $derived.by(() => {
    const users = new Map();
    for (const user of session.users) {
      users.set(user.id, { id: user.id, displayName: user.displayName });
    }
    if (watch) {
      for (const participant of watch.participants) {
        if (!users.has(participant.userId)) {
          users.set(participant.userId, {
            id: participant.userId,
            displayName: participant.displayName,
          });
        }
      }
    }
    return [...users.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
  });

  const title = $derived(media?.title ?? (watch ? `${typeLabel} #${watch.media.id}` : 'Watch details'));
  const genres = $derived(
    Array.isArray(media?.genres) ? media.genres.map((genre) => genre.name).filter(Boolean) : [],
  );
  const runtime = $derived.by(() => {
    if (!media || !watch) return '';
    if (watch.media.type === 'movie') return formatRuntime(media.runtime);
    const first = Array.isArray(media.episode_run_time) ? media.episode_run_time[0] : null;
    return formatRuntime(first);
  });
  const tvCounts = $derived.by(() => {
    if (!media || watch?.media.type !== 'tv') return '';
    const seasonsCount = media.number_of_seasons ?? 0;
    const episodesCount = media.number_of_episodes ?? 0;
    return `${seasonsCount} season${seasonsCount === 1 ? '' : 's'} · ${episodesCount} episode${episodesCount === 1 ? '' : 's'}`;
  });
  const seasons = $derived.by(() => {
    if (watch?.media.type !== 'tv' || !Array.isArray(media?.seasons)) return [];
    return [...media.seasons].sort(
      (a, b) =>
        (a.season_number === 0 ? 1 : 0) - (b.season_number === 0 ? 1 : 0) ||
        a.season_number - b.season_number,
    );
  });

  $effect(() => {
    if (dialogEl && !dialogEl.open) dialogEl.showModal();
  });

  onMount(loadWatch);

  function requestClose() {
    if (dialogEl?.open) dialogEl.close();
    else onclose();
  }

  function applyUpdated(updated) {
    watch = updated;
    upsertWatch(updated);
  }

  function syncStatus(current) {
    statusState = current.state;
    statusDate = current.dates[STATE_MAP[current.state].dateKey] ?? '';
  }

  function syncDates(current) {
    dateForm = {
      planned: current.dates.planned ?? '',
      inProgress: current.dates.inProgress ?? '',
      finished: current.dates.finished ?? '',
      dropped: current.dates.dropped ?? '',
    };
  }

  function syncPersonal(current) {
    const mine = ownParticipant(current, session.user.id);
    rating = mine?.rating ?? null;
    notes = mine?.notes ?? '';
  }

  async function loadWatch() {
    loading = true;
    loadError = '';
    try {
      const data = await getWatch(watchId);
      watch = data.watch;
      upsertWatch(data.watch);
      syncStatus(data.watch);
      syncDates(data.watch);
      syncPersonal(data.watch);
      loading = false;
      await loadMedia();
    } catch (error) {
      loadError = error.message;
      loading = false;
    }
  }

  async function loadMedia() {
    if (!watch) return;
    mediaLoading = true;
    mediaError = '';
    try {
      media = await loadTitle(watch.media.type, watch.media.id);
    } catch (error) {
      mediaError = error.message;
    } finally {
      mediaLoading = false;
    }
  }

  function chooseStatus(value) {
    if (statusState === value) return;
    statusState = value;
    statusDate = watch?.dates[STATE_MAP[value].dateKey] || todayLocalDate();
    statusError = '';
    statusMessage = '';
  }

  async function saveStatus(event) {
    event.preventDefault();
    if (statusSaving) return;
    statusSaving = true;
    statusError = '';
    statusMessage = '';
    try {
      const data = await updateWatchState(watch.id, statusState, statusDate || undefined);
      applyUpdated(data.watch);
      syncStatus(data.watch);
      syncDates(data.watch);
      statusMessage = 'Status updated.';
    } catch (error) {
      statusError = error.message;
    } finally {
      statusSaving = false;
    }
  }

  async function saveDates(event) {
    event.preventDefault();
    if (datesSaving) return;

    const patch = {};
    for (const field of DATE_FIELDS) {
      const next = dateForm[field.key] || null;
      const current = watch.dates[field.key] || null;
      if (next !== current) patch[field.key] = next;
    }
    if (Object.keys(patch).length === 0) {
      datesError = '';
      datesMessage = 'No date changes.';
      return;
    }

    datesSaving = true;
    datesError = '';
    datesMessage = '';
    try {
      const data = await patchWatchDates(watch.id, patch);
      applyUpdated(data.watch);
      syncDates(data.watch);
      syncStatus(data.watch);
      datesMessage = 'Dates saved.';
    } catch (error) {
      datesError = error.message;
    } finally {
      datesSaving = false;
    }
  }

  async function saveMe(event) {
    event.preventDefault();
    if (meSaving) return;
    meSaving = true;
    meError = '';
    meMessage = '';
    try {
      const data = await patchMyWatchData(watch.id, {
        rating,
        notes: notes.trim() === '' ? null : notes,
      });
      applyUpdated(data.watch);
      syncPersonal(data.watch);
      meMessage = 'Saved.';
    } catch (error) {
      meError = error.message;
    } finally {
      meSaving = false;
    }
  }

  async function toggleParticipant(userId, checked) {
    if (participantBusy !== null) return;
    participantBusy = userId;
    participantError = '';
    try {
      if (checked) {
        const data = await addWatchParticipants(watch.id, [userId]);
        applyUpdated(data.watch);
      } else {
        const data = await removeWatchParticipant(watch.id, userId);
        if (!data.watch) {
          removeWatchFromStore(watch.id);
          requestClose();
          return;
        }
        if (!data.watch.participants.some((p) => p.userId === session.user.id)) {
          removeWatchFromStore(watch.id);
          requestClose();
          return;
        }
        applyUpdated(data.watch);
      }
    } catch (error) {
      participantError = error.message;
      participantRevision += 1;
    } finally {
      participantBusy = null;
    }
  }

  async function confirmRemove() {
    if (deleting) return;
    deleting = true;
    deleteError = '';
    try {
      await deleteWatch(watch.id);
      removeWatchFromStore(watch.id);
      requestClose();
    } catch (error) {
      deleteError = error.message;
    } finally {
      deleting = false;
    }
  }

  async function fetchSeason(seasonNumber) {
    if (seasonLoading[seasonNumber]) return;
    seasonLoading[seasonNumber] = true;
    seasonError[seasonNumber] = '';
    try {
      seasonData[seasonNumber] = await loadSeason(watch.media.id, seasonNumber);
    } catch (error) {
      seasonError[seasonNumber] = error.message;
    } finally {
      seasonLoading[seasonNumber] = false;
    }
  }

  function toggleSeason(seasonNumber) {
    if (openSeason === seasonNumber) {
      openSeason = null;
      return;
    }
    openSeason = seasonNumber;
    if (!seasonData[seasonNumber] && !seasonLoading[seasonNumber]) {
      fetchSeason(seasonNumber);
    }
  }
</script>

<dialog class="modal detail-modal" bind:this={dialogEl} onclose={onclose}>
  <div class="modal-card">
    <header class="modal-head">
      <h2>{media?.title || 'Watch details'}</h2>
      <button class="icon-btn" type="button" aria-label="Close" onclick={requestClose}>×</button>
    </header>

    <div class="modal-body detail-body">
      {#if loading}
        <div class="detail-loading"><span class="spinner lg"></span></div>
      {:else if loadError}
        <div class="detail-error">
          <div class="alert error" role="alert">{loadError}</div>
          <div class="load-error-actions">
            <button class="btn ghost" type="button" onclick={requestClose}>Close</button>
            <button class="btn" type="button" onclick={loadWatch}>Retry</button>
          </div>
        </div>
      {:else if watch}
        <section class="hero">
          {#if media?.backdropUrl && failedBackdrop !== media.backdropUrl}
            <img
              class="hero-backdrop"
              src={media.backdropUrl}
              alt=""
              onerror={() => (failedBackdrop = media.backdropUrl)}
            />
          {/if}
          <div class="hero-inner">
            <div class="poster-frame lg">
              <span class="poster-fallback">{typeLabel}</span>
              {#if media?.posterUrl}
                <img
                  src={media.posterUrl}
                  alt=""
                  onerror={(event) => (event.currentTarget.style.display = 'none')}
                />
              {/if}
            </div>
            <div class="hero-info">
              <div class="hero-badges">
                <span class="badge type-badge">{typeLabel}</span>
                <span class={`badge state-${watch.state}`}>{info.label}</span>
              </div>
              <h3>{mediaLoading && !media ? 'Loading details…' : title}</h3>

              {#if media}
                <div class="hero-meta">
                  {#if media.date}<span>{formatDate(media.date)}</span>{/if}
                  {#if media.vote_average != null}
                    <span class="tmdb-rating">
                      ★ {formatRating(media.vote_average)}
                      <span class="muted">
                        TMDB{#if media.vote_count} · {media.vote_count.toLocaleString()} votes{/if}
                      </span>
                    </span>
                  {/if}
                  {#if runtime}<span>{runtime}</span>{/if}
                  {#if tvCounts}<span>{tvCounts}</span>{/if}
                  {#if media.status}<span>{media.status}</span>{/if}
                </div>
                {#if genres.length > 0}
                  <div class="genre-row">
                    {#each genres as genre (genre)}
                      <span class="genre-chip">{genre}</span>
                    {/each}
                  </div>
                {/if}
                {#if media.tagline}<p class="tagline">“{media.tagline}”</p>{/if}
                {#if media.overview}<p class="overview">{media.overview}</p>{/if}
              {/if}

              {#if mediaLoading}
                <div class="media-loading"><span class="spinner"></span> Loading TMDB details…</div>
              {/if}
              {#if mediaError}
                <div class="alert error media-error" role="alert">
                  <span>Could not load TMDB details: {mediaError}</span>
                  <button class="btn ghost small" type="button" onclick={loadMedia}>Retry</button>
                </div>
              {/if}
            </div>
          </div>
        </section>

        {#if seasons.length > 0}
          <section class="detail-block">
            <h3>Seasons &amp; episodes</h3>
            <div class="season-list">
              {#each seasons as season (season.season_number)}
                {const number = $derived(season.season_number)}
                {const isOpen = $derived(openSeason === number)}
                <div class="season-item {isOpen ? 'open' : ''}">
                  <button
                    type="button"
                    class="season-toggle"
                    aria-expanded={isOpen}
                    onclick={() => toggleSeason(number)}
                  >
                    <span class="season-title">{season.name || `Season ${number}`}</span>
                    <span class="season-meta">
                      {season.episode_count ?? '?'} {season.episode_count === 1 ? 'episode' : 'episodes'}{#if season.air_date}
                        · {formatDate(season.air_date)}{/if}
                    </span>
                    <span class="chevron" aria-hidden="true">{isOpen ? '−' : '+'}</span>
                  </button>

                  {#if isOpen}
                    <div class="episodes">
                      {#if seasonLoading[number]}
                        <div class="season-status">
                          <span class="spinner"></span> Loading episodes…
                        </div>
                      {:else if seasonError[number]}
                        <div class="season-status error-text">
                          <span>{seasonError[number]}</span>
                          <button
                            class="btn ghost tiny"
                            type="button"
                            onclick={() => fetchSeason(number)}
                          >
                            Retry
                          </button>
                        </div>
                      {:else if seasonData[number]?.episodes?.length}
                        {#each seasonData[number].episodes as episode (episode.id)}
                          {const still = $derived(stillUrl(episode.still_path))}
                          <article class="episode">
                            <div class="episode-still">
                              <span class="still-fallback">EP {episode.episode_number}</span>
                              {#if still}
                                <img
                                  src={still}
                                  alt=""
                                  loading="lazy"
                                  onerror={(event) => (event.currentTarget.style.display = 'none')}
                                />
                              {/if}
                            </div>
                            <div class="episode-info">
                              <div class="episode-top">
                                <strong>{episode.episode_number}. {episode.name}</strong>
                                {#if episode.air_date}
                                  <span class="muted">{formatDate(episode.air_date)}</span>
                                {/if}
                                {#if episode.vote_average > 0}
                                  <span class="ep-rating">★ {formatRating(episode.vote_average)}</span>
                                {/if}
                              </div>
                              {#if episode.overview}<p>{episode.overview}</p>{/if}
                            </div>
                          </article>
                        {/each}
                      {:else}
                        <div class="season-status">No episode information available.</div>
                      {/if}
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
          </section>
        {/if}

        <section class="detail-block">
          <h3>Watch details</h3>

          <div class="milestones">
            {#each DATE_FIELDS as field (field.key)}
              <div class="milestone {watch.dates[field.key] ? 'set' : ''}">
                <span class="milestone-label">{field.label}</span>
                <span class="milestone-value">
                  {watch.dates[field.key] ? formatDate(watch.dates[field.key]) : '—'}
                </span>
              </div>
            {/each}
          </div>

          <form class="status-form" onsubmit={saveStatus}>
            <div class="status-controls">
              <div class="segmented" role="group" aria-label="Change state">
                {#each STATE_LIST as state (state.value)}
                  <button
                    type="button"
                    class={statusState === state.value ? 'active' : ''}
                    aria-pressed={statusState === state.value}
                    onclick={() => chooseStatus(state.value)}
                  >
                    {state.label}
                  </button>
                {/each}
              </div>
              <label class="inline-date">
                <span class="sr-only">Effective date</span>
                <input type="date" required bind:value={statusDate} />
              </label>
              <button class="btn primary small" type="submit" disabled={statusSaving}>
                {statusSaving ? 'Updating…' : 'Update status'}
              </button>
            </div>
            {#if statusError}<p class="form-error" role="alert">{statusError}</p>{/if}
            {#if statusMessage}<p class="form-success">{statusMessage}</p>{/if}
          </form>

          <details class="dates-editor" bind:open={datesOpen}>
            <summary>Correct or backfill dates</summary>
            <form class="dates-form" onsubmit={saveDates}>
              <div class="form-row dates-grid">
                {#each DATE_FIELDS as field (field.key)}
                  <label class="field">
                    <span class="field-label">{field.inputLabel}</span>
                    <input type="date" bind:value={dateForm[field.key]} />
                  </label>
                {/each}
              </div>
              <p class="hint">
                Clear a date by removing it. To move to a different state, use Update status above.
              </p>
              {#if datesError}<p class="form-error" role="alert">{datesError}</p>{/if}
              {#if datesMessage}<p class="form-success">{datesMessage}</p>{/if}
              <div class="inline-actions">
                <button class="btn small" type="submit" disabled={datesSaving}>
                  {datesSaving ? 'Saving…' : 'Save dates'}
                </button>
              </div>
            </form>
          </details>
        </section>

        <section class="detail-block">
          <h3>Watched with</h3>
          <p class="hint block-hint">
            Everyone checked here has this watch in their history and can edit it.
          </p>

          <div class="watcher-list">
            {#key participantRevision}
              {#each allUsers as user (user.id)}
                <label class="check-chip {participantIds.has(user.id) ? 'checked' : ''}">
                  <input
                    type="checkbox"
                    checked={participantIds.has(user.id)}
                    disabled={participantBusy !== null}
                    onchange={(event) => toggleParticipant(user.id, event.currentTarget.checked)}
                  />
                  <span class="avatar tiny">{initials(user.displayName)}</span>
                  <span>{user.displayName}{user.id === session.user.id ? ' (you)' : ''}</span>
                </label>
              {/each}
            {/key}
          </div>
          {#if participantError}<p class="form-error" role="alert">{participantError}</p>{/if}
        </section>

        <section class="detail-block">
          <h3>Everyone’s ratings &amp; notes</h3>
          <p class="hint block-hint">
            Ratings and notes are visible to everyone included in this watch.
          </p>
          <div class="people-grid">
            {#each watch.participants as participant (participant.userId)}
              <div class="person-card">
                <div class="person-head">
                  <span class="avatar sm">{initials(participant.displayName)}</span>
                  <strong>{participant.displayName}</strong>
                  {#if participant.userId === session.user.id}
                    <span class="you-tag">you</span>
                  {/if}
                  {#if participant.rating != null}
                    <span class="person-rating">★ {formatRating(participant.rating)}</span>
                  {:else}
                    <span class="muted person-unrated">Not rated</span>
                  {/if}
                </div>
                {#if typeof participant.notes === 'string' && participant.notes.trim() !== ''}
                  <p class="person-notes">{participant.notes}</p>
                {:else}
                  <p class="person-notes empty-note">No notes yet</p>
                {/if}
              </div>
            {/each}
          </div>
        </section>

        <section class="detail-block">
          <h3>Edit your rating &amp; notes</h3>
          <form class="personal-form" onsubmit={saveMe}>
            <div class="field">
              <span class="field-label">Your rating</span>
              <Stars value={rating} onchange={(value) => (rating = value)} />
            </div>
            <label class="field">
              <span class="field-label">Your notes</span>
              <textarea
                rows="3"
                maxlength="20000"
                bind:value={notes}
                placeholder="Notes about this watch…"
              ></textarea>
            </label>
            {#if meError}<p class="form-error" role="alert">{meError}</p>{/if}
            {#if meMessage}<p class="form-success">{meMessage}</p>{/if}
            <div class="inline-actions">
              <button class="btn primary small" type="submit" disabled={meSaving}>
                {meSaving ? 'Saving…' : 'Save rating & notes'}
              </button>
            </div>
          </form>
        </section>

        <section class="detail-block danger-zone">
          {#if !confirmDelete}
            <div class="danger-row">
              <div>
                <strong>Delete this watch</strong>
                <p class="hint">Removes it from everyone’s history.</p>
              </div>
              <button
                class="btn danger small"
                type="button"
                onclick={() => (confirmDelete = true)}
              >
                Delete watch
              </button>
            </div>
          {:else}
            <div class="danger-row">
              <div>
                <strong>Delete for everyone?</strong>
                <p class="hint">This cannot be undone.</p>
              </div>
              <div class="confirm-actions">
                <button
                  class="btn ghost small"
                  type="button"
                  onclick={() => (confirmDelete = false)}
                  disabled={deleting}
                >
                  Cancel
                </button>
                <button class="btn danger small" type="button" onclick={confirmRemove} disabled={deleting}>
                  {deleting ? 'Deleting…' : 'Yes, delete'}
                </button>
              </div>
            </div>
          {/if}
          {#if deleteError}<p class="form-error" role="alert">{deleteError}</p>{/if}
        </section>
      {/if}
    </div>
  </div>
</dialog>

<style>
  .detail-body {
    padding: 0 0 24px;
  }

  .detail-loading {
    display: grid;
    place-items: center;
    min-height: 260px;
  }

  .detail-error {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 22px 20px;
  }

  .load-error-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .hero {
    position: relative;
    overflow: hidden;
    border-bottom: 1px solid var(--border-soft);
    background:
      radial-gradient(500px 220px at 12% 10%, rgba(245, 185, 66, 0.13), transparent 70%),
      linear-gradient(135deg, #1b2435, #101622);
  }

  .hero-backdrop {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.32;
  }

  .hero::after {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      90deg,
      rgba(11, 14, 20, 0.92) 0%,
      rgba(11, 14, 20, 0.72) 52%,
      rgba(11, 14, 20, 0.9) 100%
    );
    content: "";
  }

  .hero-inner {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-start;
    gap: 20px;
    padding: 22px 20px;
  }

  .hero-info {
    min-width: 0;
    flex: 1;
    padding-top: 2px;
  }

  .hero-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 8px;
  }

  .hero-info h3 {
    margin: 0 0 8px;
    font-size: clamp(1.25rem, 2.4vw, 1.65rem);
    overflow-wrap: anywhere;
  }

  .hero-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 12px;
    color: var(--muted);
    font-size: 0.84rem;
  }

  .tmdb-rating {
    color: var(--accent);
    font-weight: 700;
  }

  .tmdb-rating .muted {
    font-weight: 500;
  }

  .genre-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 10px;
  }

  .genre-chip {
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: rgba(11, 14, 20, 0.35);
    color: #c5d0e2;
    font-size: 0.74rem;
    font-weight: 600;
  }

  .tagline {
    margin: 11px 0 0;
    color: #d9c495;
    font-size: 0.86rem;
    font-style: italic;
  }

  .overview {
    margin: 10px 0 0;
    color: #d2dbea;
    font-size: 0.9rem;
    line-height: 1.55;
    white-space: pre-line;
  }

  .media-loading {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
    color: var(--muted);
    font-size: 0.84rem;
  }

  .media-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 12px;
  }

  .detail-block {
    padding: 20px 20px 0;
  }

  .detail-block + .detail-block {
    margin-top: 20px;
    padding-top: 20px;
    border-top: 1px solid var(--border-soft);
  }

  .detail-block h3 {
    margin: 0 0 12px;
    font-size: 1rem;
  }

  .block-hint {
    margin: -5px 0 11px;
  }

  .milestones {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 14px;
  }

  .milestone {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border: 1px solid var(--border-soft);
    border-radius: 10px;
    background: rgba(11, 14, 20, 0.28);
  }

  .milestone.set {
    border-color: rgba(245, 185, 66, 0.23);
    background: rgba(245, 185, 66, 0.06);
  }

  .milestone-label {
    color: var(--muted);
    font-size: 0.72rem;
    font-weight: 650;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .milestone-value {
    color: var(--muted-2);
    font-size: 0.84rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .milestone.set .milestone-value {
    color: var(--text);
  }

  .status-form,
  .dates-form,
  .personal-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .status-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .inline-date input {
    width: 156px;
  }

  .dates-editor {
    margin-top: 14px;
    border: 1px solid var(--border-soft);
    border-radius: 12px;
    background: rgba(11, 14, 20, 0.25);
  }

  .dates-editor summary {
    padding: 10px 12px;
    color: var(--muted);
    font-size: 0.85rem;
    font-weight: 650;
    cursor: pointer;
    user-select: none;
  }

  .dates-form {
    padding: 0 12px 12px;
  }

  .dates-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }

  .inline-actions {
    display: flex;
    justify-content: flex-end;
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

  .watcher-list {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-bottom: 10px;
  }

  .people-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px;
  }

  .person-card {
    padding: 10px 12px;
    border: 1px solid var(--border-soft);
    border-radius: 11px;
    background: rgba(26, 35, 51, 0.48);
  }

  .you-tag {
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(245, 185, 66, 0.12);
    color: var(--accent-strong);
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .empty-note {
    color: var(--muted-2);
    font-style: italic;
  }

  .person-head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.86rem;
  }

  .person-rating {
    margin-left: auto;
    color: var(--accent);
    font-weight: 700;
    font-size: 0.8rem;
    white-space: nowrap;
  }

  .person-unrated {
    margin-left: auto;
    font-size: 0.76rem;
  }

  .person-notes {
    margin: 8px 0 0;
    color: #c8d2e2;
    font-size: 0.84rem;
    line-height: 1.45;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .danger-zone {
    padding-bottom: 0;
  }

  .danger-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .danger-row strong {
    font-size: 0.9rem;
  }

  .danger-row .hint {
    margin-top: 2px;
  }

  .confirm-actions {
    display: flex;
    gap: 7px;
  }

  .confirm-actions .btn.danger {
    background: var(--danger);
    color: #2a090d;
    border-color: transparent;
  }

  .season-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .season-item {
    overflow: hidden;
    border: 1px solid var(--border-soft);
    border-radius: 11px;
    background: rgba(11, 14, 20, 0.25);
  }

  .season-item.open {
    border-color: var(--border);
  }

  .season-toggle {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 12px;
    border: 0;
    background: transparent;
    color: var(--text);
    text-align: left;
  }

  .season-toggle:hover {
    background: rgba(255, 255, 255, 0.03);
  }

  .season-title {
    font-weight: 650;
    font-size: 0.9rem;
  }

  .season-meta {
    margin-left: auto;
    color: var(--muted);
    font-size: 0.78rem;
    white-space: nowrap;
  }

  .chevron {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    flex: 0 0 auto;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--accent);
    font-size: 0.95rem;
    line-height: 1;
  }

  .episodes {
    border-top: 1px solid var(--border-soft);
  }

  .season-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 13px 12px;
    color: var(--muted);
    font-size: 0.84rem;
  }

  .error-text {
    color: #ffb3bd;
  }

  .episode {
    display: flex;
    align-items: flex-start;
    gap: 11px;
    padding: 10px 12px;
  }

  .episode + .episode {
    border-top: 1px solid var(--border-soft);
  }

  .episode-still {
    position: relative;
    flex: 0 0 auto;
    width: 112px;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border-radius: 7px;
    background: linear-gradient(145deg, #26334b, #141b29);
  }

  .episode-still img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .still-fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--muted-2);
    font-size: 0.7rem;
    font-weight: 700;
  }

  .episode-info {
    min-width: 0;
    flex: 1;
  }

  .episode-top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 9px;
    font-size: 0.85rem;
  }

  .ep-rating {
    color: var(--accent);
    font-size: 0.78rem;
    font-weight: 700;
  }

  .episode-info p {
    margin: 4px 0 0;
    color: var(--muted);
    font-size: 0.81rem;
    line-height: 1.45;
  }

  @media (max-width: 700px) {
    .milestones,
    .dates-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 600px) {
    .detail-body {
      padding-bottom: calc(28px + env(safe-area-inset-bottom));
    }

    .hero-inner {
      gap: 13px;
      padding: 16px;
    }

    .hero-inner :global(.poster-frame.lg) {
      width: 92px;
    }

    .detail-block {
      padding-left: 16px;
      padding-right: 16px;
    }

    .detail-block + .detail-block {
      margin-top: 18px;
      padding-top: 18px;
    }

    .status-controls {
      align-items: stretch;
      gap: 9px;
    }

    .status-controls .segmented {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
      width: 100%;
      padding: 4px;
      border-radius: 12px;
    }

    .status-controls .segmented button {
      width: 100%;
      min-height: 38px;
      padding: 8px 10px;
      white-space: nowrap;
    }

    .status-controls .inline-date {
      flex: 1 1 140px;
    }

    .status-controls .inline-date input {
      width: 100%;
      min-height: 42px;
    }

    .status-controls .btn.primary {
      flex: 1 1 130px;
      min-height: 42px;
    }

    .dates-editor summary {
      padding: 12px;
      min-height: 42px;
      display: flex;
      align-items: center;
    }

    .inline-actions .btn {
      width: 100%;
      min-height: 42px;
    }

    .check-chip {
      min-height: 38px;
      padding: 7px 11px 7px 9px;
    }

    .check-chip input {
      width: 16px;
      height: 16px;
    }

    .people-grid {
      grid-template-columns: 1fr;
    }

    .person-card {
      padding: 11px 12px;
    }

    .episode-still {
      width: 88px;
    }
  }
</style>
