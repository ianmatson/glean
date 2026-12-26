/** Whether this device can open Glean without a connection. */
class Offline {
  status = $state<'unavailable' | 'saving' | 'ready' | 'failed'>('unavailable');
  updateWaiting = $state(false);
  #waiting: ServiceWorker | null = null;

  async start() {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    this.status = 'saving';
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      const notice = (worker: ServiceWorker | null) => {
        if (!worker || !navigator.serviceWorker.controller) return;
        this.#waiting = worker;
        this.updateWaiting = true;
      };
      notice(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed') notice(worker);
          if (worker.state === 'redundant' && this.status === 'saving') this.status = 'failed';
        });
      });
      await navigator.serviceWorker.ready;
      this.status = 'ready';
    } catch {
      // Offline on an already saved copy still counts as ready.
      this.status = navigator.serviceWorker.controller ? 'ready' : 'failed';
    }
  }

  update() {
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    this.#waiting?.postMessage('activate-update');
  }
}

export const offline = new Offline();
