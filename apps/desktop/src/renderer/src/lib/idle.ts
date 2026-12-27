const CHECK_MS = 10_000;
const IDLE_AFTER_S = 5 * 60;

/** Reports when the person stops using the computer, and when they come back. */
export function watchIdle(report: (idle: boolean) => void): () => void {
  let idle = false;
  const timer = setInterval(() => {
    void window.eclipse.getIdleSeconds().then((seconds) => {
      if (seconds >= IDLE_AFTER_S === idle) return;
      idle = !idle;
      report(idle);
    });
  }, CHECK_MS);
  return () => {
    clearInterval(timer);
  };
}
