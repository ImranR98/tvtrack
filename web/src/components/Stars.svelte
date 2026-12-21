<script>
  import { formatRating } from '../lib/format.js';

  let { value = null, onchange = null } = $props();

  const stars = Array.from({ length: 10 }, (_, index) => index + 1);
  const filled = $derived(value == null ? 0 : Math.round(value));
</script>

{#if onchange}
  <div class="stars-editor">
    <div class="star-buttons" role="group" aria-label="Your rating out of 10">
      {#each stars as star (star)}
        <button
          type="button"
          class="star-btn {star <= filled ? 'on' : ''}"
          aria-label={`${star} out of 10`}
          aria-pressed={value === star}
          onclick={() => onchange(value === star ? null : star)}
        >
          ★
        </button>
      {/each}
    </div>
    <div class="stars-meta">
      <span class="stars-value">{value == null ? 'Not rated' : `${formatRating(value)} / 10`}</span>
      {#if value != null}
        <button type="button" class="clear-rating" onclick={() => onchange(null)}>Clear</button>
      {/if}
    </div>
  </div>
{:else if value != null}
  <span class="stars-readonly">★ {formatRating(value)}</span>
{/if}

<style>
  .stars-editor {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }

  .star-buttons {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 1px;
  }

  .star-btn {
    width: 27px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: #3a465c;
    font-size: 1.2rem;
    line-height: 1;
    transition: color 0.12s ease, transform 0.12s ease, background 0.12s ease;
  }

  .star-btn:hover {
    color: #d5b26f;
    background: rgba(245, 185, 66, 0.08);
    transform: translateY(-1px);
  }

  .star-btn.on {
    color: var(--accent);
  }

  .stars-meta {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .stars-value {
    color: var(--muted);
    font-size: 0.82rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .clear-rating {
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 0.78rem;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .clear-rating:hover {
    color: var(--text);
  }

  .stars-readonly {
    color: var(--accent);
    font-size: 0.84rem;
    font-weight: 700;
    white-space: nowrap;
  }

  @media (max-width: 600px) {
    .star-btn {
      width: 32px;
      height: 38px;
      font-size: 1.35rem;
    }

    .stars-editor {
      gap: 6px 10px;
    }
  }
</style>
