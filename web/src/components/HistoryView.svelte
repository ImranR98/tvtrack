<script>
  import { onMount } from 'svelte';
  import { session, loadWatchData } from '../lib/state.svelte.js';
  import { STATE_LIST, groupWatches } from '../lib/format.js';
  import WatchCard from './WatchCard.svelte';
  import WatchForm from './WatchForm.svelte';

  let filter = $state('all');
  let showAdd = $state(false);

  const counts = $derived.by(() => {
    const result = { all: session.watches.length };
    for (const state of STATE_LIST) result[state.value] = 0;
    for (const watch of session.watches) {
      result[watch.state] = (result[watch.state] ?? 0) + 1;
    }
    return result;
  });

  const filtered = $derived(
    filter === 'all' ? session.watches : session.watches.filter((watch) => watch.state === filter),
  );
  const groups = $derived(groupWatches(filtered));
  const activeFilter = $derived(STATE_LIST.find((state) => state.value === filter));

  onMount(() => {
    if (!session.watchesLoaded) loadWatchData();
  });

  function handleCreated(watch) {
    showAdd = false;
    window.location.hash = `#/watch/${watch.id}`;
  }
</script>

<section class="page">
  <div class="container">
    <header class="page-head">
      <div>
        <h1>Your watch history</h1>
        <p>
          {#if session.watchesLoaded}
            {session.watches.length === 0
              ? 'Everything you and your household watch, in one place.'
              : `${session.watches.length} ${session.watches.length === 1 ? 'watch' : 'watches'} in your journal.`}
          {:else}
            Loading your journal…
          {/if}
        </p>
      </div>
      <button
        class="btn primary"
        type="button"
        onclick={() => (showAdd = true)}
        disabled={!session.watchesLoaded}
      >
        <span aria-hidden="true">+</span> Add watch
      </button>
    </header>

    {#if !session.watchesLoaded && session.watchesLoading}
      <div class="skeleton-list" aria-label="Loading watches">
        {#each Array(4) as _, index (index)}
          <div class="skeleton-row">
            <div class="skeleton skeleton-poster"></div>
            <div class="skeleton-lines">
              <div class="skeleton" style="width: 44%; height: 18px;"></div>
              <div class="skeleton" style="width: 28%; height: 12px;"></div>
              <div class="skeleton" style="width: 60%; height: 12px;"></div>
            </div>
          </div>
        {/each}
      </div>
    {:else if !session.watchesLoaded && session.watchesError}
      <div class="alert error load-error" role="alert">
        <span>{session.watchesError}</span>
        <button class="btn ghost small" type="button" onclick={() => loadWatchData()}>Retry</button>
      </div>
    {:else}
      <div class="filter-row" role="group" aria-label="Filter watches by state">
        <button
          type="button"
          class="filter-chip {filter === 'all' ? 'active' : ''}"
          aria-pressed={filter === 'all'}
          onclick={() => (filter = 'all')}
        >
          All <span>{counts.all}</span>
        </button>
        {#each STATE_LIST as state (state.value)}
          <button
            type="button"
            class="filter-chip {filter === state.value ? 'active' : ''}"
            aria-pressed={filter === state.value}
            onclick={() => (filter = state.value)}
          >
            {state.label} <span>{counts[state.value] ?? 0}</span>
          </button>
        {/each}
      </div>

      {#if session.watches.length === 0}
        <div class="empty-state">
          <div class="empty-icon" aria-hidden="true">🎬</div>
          <h3>Your journal is empty</h3>
          <p>
            Add a movie or TV show you have watched, are watching, or want to watch. You can share
            it with everyone who watched it with you.
          </p>
          <button class="btn primary" type="button" onclick={() => (showAdd = true)}>
            <span aria-hidden="true">+</span> Add your first watch
          </button>
        </div>
      {:else if filtered.length === 0}
        <div class="empty-state">
          <h3>No {activeFilter?.label.toLowerCase()} watches</h3>
          <p>Nothing in your journal is in this state right now.</p>
          <button class="btn ghost" type="button" onclick={() => (filter = 'all')}>Show all</button>
        </div>
      {:else}
        {#each groups as group (group.key)}
          <section class="month-group">
            <h2>{group.label}</h2>
            <div class="watch-list">
              {#each group.items as watch (watch.id)}
                <WatchCard {watch} />
              {/each}
            </div>
          </section>
        {/each}
      {/if}
    {/if}
  </div>
</section>

{#if showAdd}
  <WatchForm onclose={() => (showAdd = false)} oncreated={handleCreated} />
{/if}

<style>
  .filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-bottom: 24px;
  }

  .filter-chip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 11px;
    border: 1px solid var(--border-soft);
    border-radius: 999px;
    background: rgba(20, 26, 38, 0.65);
    color: var(--muted);
    font-size: 0.82rem;
    font-weight: 600;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }

  .filter-chip span {
    min-width: 18px;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: var(--muted);
    font-size: 0.72rem;
    text-align: center;
  }

  .filter-chip:hover {
    border-color: var(--border);
    color: var(--text);
  }

  .filter-chip.active {
    border-color: rgba(245, 185, 66, 0.34);
    background: rgba(245, 185, 66, 0.12);
    color: var(--accent-strong);
  }

  .filter-chip.active span {
    background: rgba(245, 185, 66, 0.18);
    color: var(--accent-strong);
  }

  .month-group + .month-group {
    margin-top: 28px;
  }

  .month-group h2 {
    margin: 0 0 11px;
    color: var(--muted);
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .watch-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .load-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .skeleton-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .skeleton-row {
    display: flex;
    gap: 14px;
    padding: 12px 14px;
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    background: rgba(20, 26, 38, 0.5);
  }

  .skeleton-poster {
    width: 64px;
    height: 96px;
    flex: 0 0 auto;
  }

  .skeleton-lines {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 10px;
    padding-top: 4px;
  }

  .empty-icon {
    font-size: 1.7rem;
  }

  @media (max-width: 600px) {
    .filter-row {
      gap: 6px;
      margin-bottom: 20px;
    }

    .filter-chip {
      min-height: 38px;
      padding: 8px 12px;
    }

    .month-group h2 {
      margin-bottom: 9px;
    }

    .watch-list {
      gap: 9px;
    }
  }
</style>
