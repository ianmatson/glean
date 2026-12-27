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
    <h2 id="yours">It stays with you.</h2>
    <dl>
      <div>
        <dt>Easy to find again</dt>
        <dd>Every word, routine and story in a language shares one library. Search it, and practice what&nbsp;you&nbsp;find.</dd>
      </div>
      <div>
        <dt>On your device</dt>
        <dd>Your lessons, pictures and recordings stay in your browser. Glean uses your email to sign&nbsp;you&nbsp;in.</dd>
      </div>
      <div>
        <dt>Without a signal</dt>
        <dd>Sign in while you have a connection. After that, Glean works&nbsp;without&nbsp;one.</dd>
      </div>
      <div>
        <dt>Backed up by you</dt>
        <dd>Save a backup file to move your lessons to another device, or to recover them if your browser is cleared. Keep it private: anyone with the file can&nbsp;open&nbsp;it.</dd>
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
