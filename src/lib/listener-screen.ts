/** Keeps the screen on; browsers release the lock whenever the tab is hidden. */
export function holdScreenAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let done = false;
  const take = async () => {
    if (done || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
    try {
      lock = await navigator.wakeLock.request('screen');
      if (done) await lock.release();
    } catch {
      // Low battery or unsupported: the page tells people to keep the screen on.
    }
  };
  void take();
  document.addEventListener('visibilitychange', take);
  return () => {
    done = true;
    document.removeEventListener('visibilitychange', take);
    void lock?.release().catch(() => undefined);
  };
}
