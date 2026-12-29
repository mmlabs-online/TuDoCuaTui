/**
 * Registers the service worker and reports a new version (F-1001). Nothing reloads until `apply()` is called, so
 * unsaved input is never lost.
 */
export function watchForUpdate({
  onReady,
  container = navigator.serviceWorker,
  doc = document,
  reload = () => window.location.reload(),
}: {
  onReady: (apply: () => void) => void;
  container?: ServiceWorkerContainer;
  doc?: Document;
  reload?: () => void;
}): void {
  if (!container) return;
  const reported = new WeakSet<ServiceWorker>();

  // The worker's own state, not `controllerchange`: that event does not fire in an uncontrolled tab.
  const applier = (worker: ServiceWorker) => {
    let started = false;
    let reloaded = false;
    const finish = () => {
      if (reloaded || (worker.state !== "activated" && worker.state !== "redundant")) return;
      reloaded = true;
      reload();
    };
    return () => {
      if (started) return;
      started = true;
      worker.addEventListener("statechange", finish);
      finish();
      if (!reloaded) worker.postMessage({ type: "SKIP_WAITING" });
    };
  };

  // No active worker = first install, not an update.
  const check = (reg: ServiceWorkerRegistration) => {
    const worker = reg.waiting;
    if (!reg.active || !worker || reported.has(worker)) return;
    reported.add(worker);
    onReady(applier(worker));
  };

  const follow = (reg: ServiceWorkerRegistration) => {
    const installing = reg.installing;
    installing?.addEventListener("statechange", () => {
      if (installing.state === "installed") check(reg);
    });
  };

  container.register("/sw.js", { updateViaCache: "none" }).then(
    (reg) => {
      check(reg);
      follow(reg);
      reg.addEventListener("updatefound", () => follow(reg));
      // An app resumed from the background may not navigate for days.
      doc.addEventListener("visibilitychange", () => {
        if (doc.visibilityState === "visible") reg.update().catch(() => {});
      });
    },
    () => {}, // no worker: the app works without one
  );
}
