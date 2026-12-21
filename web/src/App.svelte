<script>
  import { onMount } from 'svelte';
  import { getMe, logout } from './lib/api.js';
  import { loadWatchData, resetSession, session } from './lib/state.svelte.js';
  import { initials } from './lib/format.js';
  import Login from './components/Login.svelte';
  import HistoryView from './components/HistoryView.svelte';
  import RecommendationsView from './components/RecommendationsView.svelte';
  import WatchDetail from './components/WatchDetail.svelte';

  let booting = $state(true);
  let authNotice = $state('');
  let hash = $state(window.location.hash || '#/');

  function parseRoute(value) {
    const path = value.replace(/^#/, '') || '/';
    const detail = path.match(/^\/watch\/(\d+)$/);
    if (detail) return { view: 'history', watchId: Number(detail[1]) };
    if (path === '/recommendations') return { view: 'recommendations', watchId: null };
    return { view: 'history', watchId: null };
  }

  const route = $derived(parseRoute(hash));
  const pageTitle = $derived(
    !session.user
      ? 'Sign in · tvtrack'
      : route.watchId !== null
        ? 'Watch details · tvtrack'
        : route.view === 'recommendations'
          ? 'Recommendations · tvtrack'
          : 'History · tvtrack',
  );

  onMount(() => {
    const onUnauthorized = () => {
      if (!session.user) return;
      resetSession();
      authNotice = 'Your session expired. Please sign in again.';
      window.location.hash = '#/';
      hash = '#/';
    };
    window.addEventListener('tvtrack:unauthorized', onUnauthorized);
    boot();
    return () => window.removeEventListener('tvtrack:unauthorized', onUnauthorized);
  });

  function syncHash() {
    hash = window.location.hash || '#/';
  }

  async function boot() {
    try {
      const data = await getMe();
      session.user = data.user;
      await loadWatchData();
    } catch (error) {
      session.user = null;
      if (error.status !== 401) authNotice = error.message;
    } finally {
      booting = false;
    }
  }

  function handleLogin(user) {
    resetSession();
    session.user = user;
    authNotice = '';
    window.location.hash = '#/';
    hash = '#/';
    loadWatchData();
  }

  async function handleLogout() {
    try {
      await logout();
    } catch {
      // The local session is cleared even if the request fails.
    }
    resetSession();
    authNotice = '';
    window.location.hash = '#/';
    hash = '#/';
  }

  function closeDetail() {
    window.location.hash = '#/';
    hash = '#/';
  }
</script>

<svelte:window onhashchange={syncHash} />
<svelte:head><title>{pageTitle}</title></svelte:head>

{#if session.user}
  <header class="topbar">
    <div class="container topbar-inner">
      <a class="brand" href="#/" aria-label="tvtrack home">
        <span class="brand-mark" aria-hidden="true">▶</span>
        <span>tvtrack</span>
      </a>

      <nav class="nav" aria-label="Main navigation">
        <a
          href="#/"
          class={route.view === 'history' ? 'active' : ''}
          aria-current={route.view === 'history' ? 'page' : undefined}
        >
          History
        </a>
        <a
          href="#/recommendations"
          class={route.view === 'recommendations' ? 'active' : ''}
          aria-current={route.view === 'recommendations' ? 'page' : undefined}
        >
          Recommendations
        </a>
      </nav>

      <div class="user-menu">
        <span class="avatar" aria-hidden="true">{initials(session.user.displayName)}</span>
        <span class="user-meta">
          <strong>{session.user.displayName}</strong>
          <span>Jellyfin</span>
        </span>
        <button class="btn ghost small" type="button" onclick={handleLogout}>Log out</button>
      </div>
    </div>
  </header>
{/if}

<main>
  {#if booting}
    <div class="boot-screen" aria-label="Loading">
      <span class="spinner lg"></span>
    </div>
  {:else if !session.user}
    <Login notice={authNotice} onlogin={handleLogin} />
  {:else if route.view === 'recommendations'}
    <RecommendationsView />
  {:else}
    <HistoryView />
  {/if}
</main>

{#if session.user && route.watchId !== null}
  {#key route.watchId}
    <WatchDetail watchId={route.watchId} onclose={closeDetail} />
  {/key}
{/if}
