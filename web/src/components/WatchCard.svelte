<script>
  import { onMount } from 'svelte';
  import { loadTitle } from '../lib/catalog.js';
  import { session } from '../lib/state.svelte.js';
  import {
    STATE_MAP,
    activityDate,
    formatDate,
    formatRating,
    ownParticipant,
  } from '../lib/format.js';

  let { watch } = $props();

  let detail = $state(null);
  let loading = $state(true);
  let error = $state('');
  let failedPoster = $state('');

  const info = $derived(STATE_MAP[watch.state] ?? STATE_MAP.planned);
  const typeLabel = $derived(watch.media.type === 'tv' ? 'TV' : 'Movie');
  const date = $derived(activityDate(watch));
  const me = $derived(ownParticipant(watch, session.user.id));
  const ratedParticipants = $derived(watch.participants.filter((p) => p.rating != null));
  const otherWatchers = $derived(
    watch.participants
      .filter((p) => p.userId !== session.user.id)
      .map((p) => p.displayName),
  );
  const otherNotes = $derived(
    watch.participants.filter(
      (p) => p.userId !== session.user.id && typeof p.notes === 'string' && p.notes.trim() !== '',
    ),
  );

  async function load() {
    loading = true;
    error = '';
    try {
      detail = await loadTitle(watch.media.type, watch.media.id);
    } catch (err) {
      error = err.message || 'Details unavailable';
    } finally {
      loading = false;
    }
  }

  onMount(load);
</script>

<article class="watch-card {error ? 'error-state' : ''}">
  <a class="watch-card-main" href={`#/watch/${watch.id}`}>
    <div class="poster-frame md">
      <span class="poster-fallback">{typeLabel}</span>
      {#if detail?.posterUrl && failedPoster !== detail.posterUrl}
        <img
          src={detail.posterUrl}
          alt=""
          loading="lazy"
          onerror={() => (failedPoster = detail.posterUrl)}
        />
      {/if}
    </div>

    <div class="card-main">
      <div class="card-top">
        <div class="title-wrap">
          <div class="title-line">
            {#if detail}
              <h3>{detail.title}</h3>
            {:else if loading}
              <div class="skeleton title-skel"></div>
            {:else}
              <h3>{typeLabel} #{watch.media.id}</h3>
            {/if}
            <span class={`badge state-${watch.state} state-mobile`}>{info.label}</span>
          </div>

          {#if detail}
            <div class="meta-line">
              <span class="badge type-badge">{typeLabel}</span>
              {#if detail.date}<span>{detail.date.slice(0, 4)}</span>{/if}
            </div>
          {:else if loading}
            <div class="skeleton meta-skel"></div>
          {:else}
            <div class="meta-line">
              <span class="badge type-badge">{typeLabel}</span>
              <span class="muted">Details unavailable</span>
            </div>
          {/if}
        </div>

        <div class="card-side">
          <span class={`badge state-${watch.state} state-desktop`}>{info.label}</span>
          <span class="watch-date">{info.dateLabel} {formatDate(date)}</span>
          {#if otherWatchers.length}
            <span class="with-line">with {otherWatchers.join(', ')}</span>
          {/if}
        </div>
      </div>

      <div class="ratings-line">
        {#if detail && detail.vote_average != null}
          <span class="rating">
            <span class="star">★</span>
            {formatRating(detail.vote_average)}
            <span class="muted">TMDB</span>
          </span>
        {/if}
        {#each ratedParticipants as participant (participant.userId)}
          <span class="rating">
            <span class="star">★</span>
            {formatRating(participant.rating)}
            <span class="muted">
              {participant.userId === session.user.id ? 'You' : participant.displayName}
            </span>
          </span>
        {/each}
        {#if detail && ratedParticipants.length === 0}
          <span class="muted no-ratings">No personal ratings yet</span>
        {/if}
      </div>

      {#if me?.notes}
        <p class="notes-preview">{me.notes}</p>
      {/if}
      {#if otherNotes.length > 0}
        <div class="other-notes">
          {#each otherNotes as participant (participant.userId)}
            <p class="other-note">
              <span class="note-author">{participant.displayName}:</span>
              {participant.notes}
            </p>
          {/each}
        </div>
      {/if}
    </div>
  </a>

  {#if error}
    <div class="card-error">
      <span>{error}</span>
      <button type="button" class="btn ghost tiny" onclick={load}>Retry details</button>
    </div>
  {/if}
</article>

<style>
  .watch-card {
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    background: linear-gradient(135deg, rgba(26, 35, 51, 0.88), rgba(18, 24, 36, 0.92));
    transition: border-color 0.15s ease, transform 0.15s ease, background 0.15s ease;
  }

  .watch-card:hover {
    border-color: rgba(245, 185, 66, 0.34);
    background: linear-gradient(135deg, rgba(29, 39, 58, 0.94), rgba(19, 26, 39, 0.96));
    transform: translateY(-1px);
  }

  .watch-card-main {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    padding: 12px 14px;
  }

  .card-main {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .card-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .title-wrap {
    min-width: 0;
    flex: 1;
  }

  .title-line {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .title-line h3 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 1.02rem;
    overflow-wrap: anywhere;
  }

  .state-mobile {
    display: none;
    flex: 0 0 auto;
    margin-top: 1px;
  }

  .meta-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 10px;
    margin-top: 5px;
    color: var(--muted);
    font-size: 0.79rem;
  }

  .card-side {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    align-items: flex-end;
    gap: 5px;
    max-width: 240px;
  }

  .watch-date {
    color: var(--muted);
    font-size: 0.76rem;
    text-align: right;
    white-space: nowrap;
  }

  .with-line {
    color: var(--muted);
    font-size: 0.76rem;
    line-height: 1.35;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .ratings-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 11px;
    min-height: 20px;
    font-size: 0.8rem;
  }

  .rating {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 650;
    white-space: nowrap;
  }

  .star {
    color: var(--accent);
  }

  .rating .muted {
    font-size: 0.75rem;
    font-weight: 500;
  }

  .no-ratings {
    font-size: 0.77rem;
  }

  .notes-preview {
    display: -webkit-box;
    margin: 0;
    padding-left: 9px;
    overflow: hidden;
    border-left: 2px solid var(--border);
    color: #c6d1e3;
    font-size: 0.84rem;
    line-height: 1.45;
    white-space: pre-line;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .other-notes {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 2px;
    padding-left: 9px;
    border-left: 2px solid var(--border-soft);
  }

  .other-note {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    color: var(--muted);
    font-size: 0.8rem;
    line-height: 1.4;
    white-space: pre-line;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .note-author {
    color: #c6d1e3;
    font-weight: 650;
  }

  .title-skel {
    width: 55%;
    height: 18px;
  }

  .meta-skel {
    width: 34%;
    height: 11px;
    margin-top: 7px;
  }

  .card-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 14px;
    border-top: 1px solid var(--border-soft);
    background: rgba(255, 123, 139, 0.06);
    color: #ffb3bd;
    font-size: 0.8rem;
  }

  @media (max-width: 580px) {
    .watch-card-main {
      gap: 11px;
      padding: 10px;
    }

    .card-main {
      gap: 7px;
    }

    .card-top {
      flex-direction: column;
      align-items: stretch;
      gap: 5px;
    }

    .state-desktop {
      display: none;
    }

    .state-mobile {
      display: inline-flex;
    }

    .card-side {
      align-items: flex-end;
      gap: 2px;
      max-width: 100%;
    }

    .watch-date {
      white-space: normal;
    }

    .ratings-line {
      gap: 4px 10px;
    }

    .notes-preview,
    .other-note {
      font-size: 0.83rem;
    }
  }
</style>
