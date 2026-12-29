import { describe, expect, it, vi } from "vitest";

import { watchForUpdate } from "./appUpdate";

class FakeWorker extends EventTarget {
  postMessage = vi.fn();
  constructor(public state: ServiceWorkerState = "installed") {
    super();
  }
  to(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeRegistration extends EventTarget {
  active: FakeWorker | null = new FakeWorker("activated");
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(() => Promise.resolve());

  /** A new worker starts installing, and (with `updatefound`) the browser says so. */
  find(worker = new FakeWorker("installing")) {
    this.installing = worker;
    this.dispatchEvent(new Event("updatefound"));
    return worker;
  }

  install(worker: FakeWorker) {
    this.installing = null;
    this.waiting = worker;
    worker.to("installed");
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

async function watch(reg = new FakeRegistration()) {
  const onReady = vi.fn<(apply: () => void) => void>();
  const reload = vi.fn();
  const register = vi.fn(() => Promise.resolve(reg));
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  watchForUpdate({
    onReady,
    reload,
    doc: doc as unknown as Document,
    container: { register } as unknown as ServiceWorkerContainer,
  });
  await flush();
  const apply = () => onReady.mock.calls[0][0]();
  return { reg, onReady, reload, register, doc, apply };
}

function withWaiting() {
  const reg = new FakeRegistration();
  reg.waiting = new FakeWorker();
  return { reg, worker: reg.waiting };
}

describe("watchForUpdate", () => {
  it("registers /sw.js without the HTTP cache", async () => {
    const { register } = await watch();
    expect(register).toHaveBeenCalledWith("/sw.js", { updateViaCache: "none" });
  });

  it("reports nothing on a first install (no active worker)", async () => {
    const reg = new FakeRegistration();
    reg.active = null;
    const { onReady } = await watch(reg);
    reg.install(reg.find());
    expect(onReady).not.toHaveBeenCalled();
  });

  it("reports a worker that is already waiting", async () => {
    const { onReady } = await watch(withWaiting().reg);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("reports a worker that is already installing", async () => {
    const reg = new FakeRegistration();
    const worker = new FakeWorker("installing");
    reg.installing = worker;
    const { onReady } = await watch(reg);
    expect(onReady).not.toHaveBeenCalled();
    reg.install(worker);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("reports a worker found later, once per worker", async () => {
    const { reg, onReady } = await watch();
    const worker = reg.find();
    reg.dispatchEvent(new Event("updatefound"));
    reg.install(worker);
    expect(onReady).toHaveBeenCalledTimes(1);
    reg.install(reg.find());
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  it("never reloads without apply(), even when another tab activates the worker", async () => {
    const { reg, worker } = withWaiting();
    const { reload } = await watch(reg);
    worker.to("activating");
    worker.to("activated");
    expect(reload).not.toHaveBeenCalled();
    expect(worker.postMessage).not.toHaveBeenCalled();
  });

  it("apply() posts SKIP_WAITING and reloads once, only after `activated`", async () => {
    const { reg, worker } = withWaiting();
    const { reload, apply } = await watch(reg);
    apply();
    apply();
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    worker.to("activating");
    expect(reload).not.toHaveBeenCalled();
    worker.to("activated");
    worker.to("redundant");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(["activated", "redundant"] as const)(
    "apply() reloads directly when the worker is already %s",
    async (state) => {
      const { reg, worker } = withWaiting();
      const { reload, apply } = await watch(reg);
      worker.to(state);
      apply();
      expect(reload).toHaveBeenCalledTimes(1);
      expect(worker.postMessage).not.toHaveBeenCalled();
    },
  );

  it("checks for an update when the page becomes visible, ignoring failures", async () => {
    const { reg, doc } = await watch();
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(reg.update).not.toHaveBeenCalled();
    reg.update.mockImplementation(() => Promise.reject(new Error("offline")));
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it("swallows a rejected register()", async () => {
    const register = vi.fn(() => Promise.reject(new Error("blocked")));
    const onReady = vi.fn();
    watchForUpdate({ onReady, container: { register } as unknown as ServiceWorkerContainer });
    await flush();
    expect(onReady).not.toHaveBeenCalled();
  });

  it("does nothing without service worker support", () => {
    // jsdom has no navigator.serviceWorker.
    const onReady = vi.fn();
    expect(() => watchForUpdate({ onReady })).not.toThrow();
    expect(onReady).not.toHaveBeenCalled();
  });
});
