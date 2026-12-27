<script lang="ts">
  import Front from '../components/Front.svelte';
  import { account } from '../lib/account.svelte';
  import { describe } from '../lib/before';
  import { attempt } from '../lib/notice.svelte';

  /** Work from before there were accounts. Only whoever made it can say whose it is. */
  const found = account.earlier!;
  const { what, when } = describe(found);
  let doing = $state(false);
  let slow = $state(false);
  async function decide(answer: () => Promise<void>) {
    if (doing) return;
    doing = true;
    const timer = setTimeout(() => (slow = true), 500);
    await attempt(answer);
    clearTimeout(timer);
    doing = slow = false;
  }
</script>

<Front>
  <h1 tabindex="-1">{found.lessons ? 'Are these lessons yours?' : 'Is this work yours?'}</h1>
  <p class="lead"><b>{what}</b>, made on this device before Glean had accounts. Last changed on {when}.</p>
  <div class="choices">
    <button class="btn primary" aria-disabled={slow} onclick={() => decide(() => account.take())}>{slow ? 'One moment…' : 'Yes, add to my account'}</button>
    <button class="btn" aria-disabled={slow} onclick={() => decide(() => account.decline())}>Leave for now</button>
  </div>
  <p class="soft small note">Only one account can claim this work. If you’re unsure, you can decide later in Settings. This work won’t upload unless you add it and turn on sync.</p>
  {#snippet foot()}<p>{account.email ? `Signed in as ${account.email}` : 'You’re signed in.'}</p><button class="out" onclick={() => attempt(() => account.signOut())}>Sign out</button>{/snippet}
</Front>

<style>
  .choices { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
  .choices .btn { min-height: 56px; padding-inline: 28px; border-radius: 28px; }
  .note { max-width: 56ch; }
  p { overflow-wrap: anywhere; }
  .out { border-radius: 12px; text-decoration: underline; text-underline-offset: 0.22em; text-decoration-thickness: 1px; }
  @media (max-width: 480px) { .choices .btn { flex: 1 1 100%; white-space: normal; } }
</style>
