<script>
  import { login } from '../lib/api.js';

  let { notice = '', onlogin } = $props();

  let username = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    try {
      const data = await login(username.trim(), password);
      onlogin(data.user);
    } catch (err) {
      error = err.message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="login-page">
  <div class="login-card">
    <div class="login-brand">
      <span class="brand-mark" aria-hidden="true">▶</span>
      <span>tvtrack</span>
    </div>
    <h1>Welcome back</h1>
    <p class="login-sub">
      Sign in with your Jellyfin account to open your household’s shared watch journal.
    </p>

    {#if notice}
      <div class="alert info" role="status">{notice}</div>
    {/if}

    <form onsubmit={submit}>
      <label class="field">
        <span class="field-label">Username</span>
        <input
          type="text"
          name="username"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          required
          bind:value={username}
          placeholder="Your Jellyfin username"
        />
      </label>
      <label class="field">
        <span class="field-label">Password</span>
        <input
          type="password"
          name="password"
          autocomplete="current-password"
          required
          bind:value={password}
          placeholder="Your Jellyfin password"
        />
      </label>

      {#if error}
        <p class="form-error" role="alert">{error}</p>
      {/if}

      <button class="btn primary login-submit" type="submit" disabled={busy}>
        {#if busy}<span class="spinner"></span>{/if}
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>

    <p class="login-foot">
      Your password goes only to Jellyfin. tvtrack never stores it.
    </p>
  </div>
</div>

<style>
  .login-page {
    display: grid;
    place-items: center;
    min-height: 100vh;
    padding: 28px 16px;
    background:
      radial-gradient(620px 360px at 50% 0%, rgba(245, 185, 66, 0.13), transparent 70%),
      radial-gradient(460px 300px at 85% 90%, rgba(95, 132, 255, 0.09), transparent 70%);
  }

  .login-card {
    width: min(420px, 100%);
    padding: 30px 28px 24px;
    border: 1px solid var(--border);
    border-radius: 20px;
    background: linear-gradient(180deg, rgba(26, 35, 51, 0.92), rgba(17, 23, 35, 0.96));
    box-shadow: var(--shadow);
  }

  .login-brand {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-bottom: 24px;
    font-size: 1.08rem;
    font-weight: 750;
  }

  h1 {
    margin-bottom: 8px;
    font-size: 1.65rem;
  }

  .login-sub {
    margin-bottom: 20px;
    color: var(--muted);
    line-height: 1.5;
  }

  .alert {
    margin-bottom: 16px;
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .login-submit {
    width: 100%;
    min-height: 42px;
    margin-top: 2px;
  }

  .login-foot {
    margin: 18px 0 0;
    color: var(--muted-2);
    font-size: 0.78rem;
    text-align: center;
  }

  @media (max-width: 480px) {
    .login-card {
      padding: 24px 20px 20px;
    }
  }
</style>
