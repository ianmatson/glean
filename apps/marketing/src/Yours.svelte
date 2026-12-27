<script lang="ts">
  import { arrive } from './arrive';
</script>

<section aria-labelledby="yours">
  <!-- The mark: something worth keeping, dropped into the hook that keeps it. -->
  <svg class="mark" viewBox="0 0 64 64" aria-hidden="true" {@attach arrive(0.4)}>
    <circle cx="28.6" cy="23.4" r="18.4" />
    <path d="M50.2 5H58.9V29.9A30.3 30.3 0 0 1 5.4 49.4L12 43.8A21.6 21.6 0 0 0 50.2 29.9Z" />
  </svg>

  <div class="text">
    <h2 id="yours">Where do my lessons go?</h2>
    <dl>
      <div>
        <dt>One library</dt>
        <dd>Search across lessons to find a word and hear it in the original recording.</dd>
      </div>
      <div>
        <dt>Offline access</dt>
        <dd>Sign in with your email while you’re online. Glean saves lessons in your browser so you can record and practice offline.</dd>
      </div>
      <div>
        <dt>Other devices</dt>
        <dd>Sign in with the same email on your other devices. Glean syncs lessons, photos and recordings by default. You can pause sync in Settings.</dd>
      </div>
      <div>
        <dt>Backups</dt>
        <dd>Deletions sync too. Save a backup in Settings and keep it somewhere private. Anyone with the file can open it.</dd>
      </div>
    </dl>
  </div>
</section>

<style>
  section {
    display: grid;
    gap: clamp(48px, 8vw, 72px);
    padding: var(--space) var(--edge);
  }
  .mark { display: block; width: min(64vw, 300px); overflow: visible; }
  .mark circle { fill: var(--gold); transition: translate 700ms cubic-bezier(0.34, 1.2, 0.64, 1), opacity 160ms ease-out; }
  .mark path { fill: currentColor; }
  .mark:global(.waiting) circle { translate: 0 -26px; opacity: 0; }

  .text { display: grid; align-content: center; gap: clamp(32px, 4vw, 52px); }
  dl { display: grid; gap: 26px; margin: 0; max-width: 34em; }
  dt { font-size: 20px; font-weight: 600; letter-spacing: -0.015em; line-height: 1.25; }
  dd { margin: 6px 0 0; color: var(--ink-2); font-size: 17px; line-height: 1.5; text-wrap: pretty; }

  @media (min-width: 900px) {
    section { grid-template-columns: minmax(0, 4fr) minmax(0, 7fr); gap: clamp(64px, 9vw, 144px); align-items: center; }
    .mark { width: 100%; }
    dl { grid-template-columns: 1fr 1fr; gap: 36px clamp(32px, 4vw, 56px); max-width: none; }
  }
</style>
