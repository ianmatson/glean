/** Keeps the screen on while someone's hands are busy. Returns a way to stop. */
export function stayAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let wanted = true;
  // The system takes the lock back whenever the page is hidden.
  const ask = async () => {
    if (!wanted || document.hidden || (lock && !lock.released)) return;
    try {
      lock = await navigator.wakeLock.request('screen');
      if (!wanted) void lock.release();
    } catch {
      // Low battery or an older browser. The screen dims as usual.
    }
  };
  if (!('wakeLock' in navigator)) return () => {};
  void ask();
  document.addEventListener('visibilitychange', ask);
  return () => {
    wanted = false;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release().catch(() => {});
  };
}
