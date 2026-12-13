import { describe, expect, it } from "vitest";

import type { RenderLookup } from "@/data/aiRender";
import type { CreditView } from "@/data/aiCredits";
import type { AiLoad } from "@/features/items/aiFill";
import {
  aiRenderAvailability,
  initialTryOn,
  tryOnReducer,
  type RenderAvailability,
  type TryOnEvent,
  type TryOnSelection,
  type TryOnState,
} from "./tryOn";

const view = (o: Partial<CreditView> = {}): CreditView => ({
  balance: { period: "2026-12", monthly: 20, lasting: 0, total: 20 },
  welcome: "approved",
  capReached: false,
  costs: { photo_fill: 1, suggest: 1, outfit_render: 13 },
  provider: "openai" as CreditView["provider"],
  render: { provider: "openai", capReached: false, enabled: true },
  ...o,
});
const loaded = (o: Partial<CreditView> = {}): AiLoad => ({ state: "loaded", view: view(o) });
const withTotal = (total: number, welcome: "approved" | "pending" = "approved") =>
  loaded({ balance: { period: "p", monthly: total, lasting: 0, total }, welcome });
const lk = (o: Partial<RenderLookup> = {}): RenderLookup => ({
  renderId: null,
  stale: false,
  cost: 13,
  notShown: [],
  ...o,
});

describe("aiRenderAvailability", () => {
  it("lookup null is checking", () => {
    expect(aiRenderAvailability(loaded(), null, "render")).toEqual({ kind: "checking" });
    expect(aiRenderAvailability({ state: "loading" }, null, "redraw")).toEqual({
      kind: "checking",
    });
  });

  it("cost 0 with a render is free under every gate", () => {
    const loads: AiLoad[] = [
      loaded({ render: { provider: null, capReached: false, enabled: true } }),
      loaded({ render: { provider: "openai", capReached: true, enabled: true } }),
      withTotal(0, "pending"),
      withTotal(0),
      { state: "loading" },
      { state: "error", code: "network" },
    ];
    for (const l of loads) {
      expect(aiRenderAvailability(l, lk({ cost: 0, renderId: "r1" }), "render")).toEqual({
        kind: "free",
        renderId: "r1",
      });
    }
  });

  it("cost 0 without a render is nothing_to_draw, also with gates closed", () => {
    expect(aiRenderAvailability(loaded(), lk({ cost: 0 }), "render")).toEqual({
      kind: "nothing_to_draw",
    });
    expect(aiRenderAvailability({ state: "loading" }, lk({ cost: 0 }), "render")).toEqual({
      kind: "nothing_to_draw",
    });
  });

  it("availability: render.enabled false -> tryon_off, ahead of the other gates", () => {
    const off = { provider: null, capReached: true, enabled: false } as const;
    expect(aiRenderAvailability(loaded({ render: off }), lk(), "render")).toEqual({
      kind: "tryon_off",
    });
    expect(
      aiRenderAvailability(
        loaded({
          render: off,
          balance: { period: "p", monthly: 0, lasting: 0, total: 0 },
        }),
        lk(),
        "render",
      ),
    ).toEqual({ kind: "tryon_off" });
  });

  it("cost 0 with a render stays free when try-on is off", () => {
    const off = loaded({ render: { provider: "openai", capReached: false, enabled: false } });
    expect(aiRenderAvailability(off, lk({ cost: 0, renderId: "r1" }), "render")).toEqual({
      kind: "free",
      renderId: "r1",
    });
  });

  it("redraw availability with try-on off -> tryon_off", () => {
    const off = loaded({ render: { provider: "openai", capReached: false, enabled: false } });
    expect(aiRenderAvailability(off, lk({ cost: 0, renderId: "r1" }), "redraw")).toEqual({
      kind: "tryon_off",
    });
  });

  it("paid: loading and load_error", () => {
    expect(aiRenderAvailability({ state: "loading" }, lk(), "render")).toEqual({ kind: "loading" });
    expect(aiRenderAvailability({ state: "error", code: "x" }, lk(), "render")).toEqual({
      kind: "load_error",
    });
  });

  it("paid: gate order and balance", () => {
    expect(
      aiRenderAvailability(
        loaded({
          render: { provider: null, capReached: true, enabled: true },
          balance: { period: "p", monthly: 0, lasting: 0, total: 0 },
        }),
        lk(),
        "render",
      ),
    ).toEqual({ kind: "ai_off" });
    expect(
      aiRenderAvailability(
        loaded({ render: { provider: "openai", capReached: true, enabled: true } }),
        lk(),
        "render",
      ),
    ).toEqual({ kind: "cap_off" });
    expect(aiRenderAvailability(withTotal(12, "pending"), lk(), "render")).toEqual({
      kind: "welcome_pending",
    });
    expect(aiRenderAvailability(withTotal(12), lk(), "render")).toEqual({ kind: "out_of_credit" });
    expect(aiRenderAvailability(withTotal(13), lk(), "render")).toEqual({
      kind: "ready",
      cost: 13,
      total: 13,
    });
  });

  it("ignores the text gates", () => {
    expect(
      aiRenderAvailability(loaded({ provider: null, capReached: true }), lk(), "render"),
    ).toEqual({ kind: "ready", cost: 13, total: 20 });
  });

  it("redraw costs the render price and applies the gates even when lookup.cost is 0", () => {
    const hit = lk({ cost: 0, renderId: "r1" });
    expect(aiRenderAvailability(loaded(), hit, "redraw")).toEqual({
      kind: "ready",
      cost: 13,
      total: 20,
    });
    expect(aiRenderAvailability(withTotal(5), hit, "redraw")).toEqual({ kind: "out_of_credit" });
    expect(
      aiRenderAvailability(
        loaded({ render: { provider: null, capReached: false, enabled: true } }),
        hit,
        "redraw",
      ),
    ).toEqual({ kind: "ai_off" });
  });
});

const sel: TryOnSelection = { itemIds: ["a", "b"], characterId: "nu" };
const READY_AV: RenderAvailability = { kind: "ready", cost: 13, total: 20 };
const run = (events: TryOnEvent[], from: TryOnState = initialTryOn) =>
  events.reduce(tryOnReducer, from);
const open = (): TryOnState => run([{ type: "OPEN", selection: sel }]);
const ready = (lookup = lk()): TryOnState => run([{ type: "LOOKUP_OK", seq: 1, lookup }], open());
const tapRender = (accepted: boolean, availability: RenderAvailability = READY_AV): TryOnEvent => ({
  type: "TAP_RENDER",
  availability,
  noticeAccepted: accepted,
});
const generating = (): TryOnState => run([tapRender(true)], ready());
const done = (): TryOnState =>
  run(
    [
      {
        type: "RENDER_OK",
        seq: 2,
        result: { renderId: "r2", cached: false, stale: false, notShown: [] },
      },
    ],
    generating(),
  );
const failed = (keyKept: boolean): TryOnState =>
  run(
    [{ type: "RENDER_FAILED", seq: 2, code: "internal", status: 500, requestId: "q", keyKept }],
    generating(),
  );

describe("tryOnReducer: lookup", () => {
  it("OPEN → looking; LOOKUP_OK paid → ready; free → done; nothing → blocked", () => {
    const s = open();
    expect(s).toMatchObject({ kind: "looking", seq: 1, selection: sel });
    expect(ready()).toMatchObject({ kind: "ready", seq: 1 });
    expect(ready(lk({ cost: 0, renderId: "r1", stale: true, notShown: ["x"] }))).toMatchObject({
      kind: "done",
      source: "lookup",
      renderId: "r1",
      stale: true,
      notShown: ["x"],
    });
    expect(ready(lk({ cost: 0 }))).toMatchObject({ kind: "blocked", reason: "nothing_to_draw" });
  });

  it("LOOKUP_FAILED: not_configured blocks, others fail; retry goes to looking", () => {
    expect(run([{ type: "LOOKUP_FAILED", seq: 1, code: "not_configured" }], open())).toMatchObject({
      kind: "blocked",
      reason: "not_configured",
    });
    const f = run([{ type: "LOOKUP_FAILED", seq: 1, code: "network" }], open());
    expect(f).toMatchObject({ kind: "failed", phase: "lookup" });
    expect(
      run([{ type: "TAP_RETRY", availability: READY_AV, noticeAccepted: true }], f),
    ).toMatchObject({
      kind: "looking",
      seq: 2,
    });
  });

  it("stale seq is ignored", () => {
    const s = open();
    expect(tryOnReducer(s, { type: "LOOKUP_OK", seq: 0, lookup: lk() })).toBe(s);
    expect(tryOnReducer(s, { type: "LOOKUP_FAILED", seq: 0, code: "x" })).toBe(s);
  });
});

describe("tryOnReducer: paid taps", () => {
  it("notice not accepted → needs_notice; accept → generating; decline → ready", () => {
    const r = ready();
    const n = tryOnReducer(r, tapRender(false));
    expect(n).toMatchObject({ kind: "needs_notice", notice: true, cost: 13 });
    expect(tryOnReducer(n, { type: "ACCEPT_NOTICE" })).toMatchObject({
      kind: "generating",
      seq: 2,
    });
    expect(tryOnReducer(n, { type: "DECLINE_NOTICE" })).toEqual(r);
  });

  it("notice accepted → generating with the intent and cost", () => {
    expect(generating()).toMatchObject({
      kind: "generating",
      cost: 13,
      intent: { itemIds: ["a", "b"], characterId: "nu", redraw: false },
    });
  });

  it("blocking availability → blocked; loading / load_error / checking → unchanged", () => {
    const r = ready();
    expect(tryOnReducer(r, tapRender(true, { kind: "out_of_credit" }))).toMatchObject({
      kind: "blocked",
      reason: "out_of_credit",
    });
    for (const kind of ["loading", "load_error", "checking"] as const) {
      expect(tryOnReducer(r, tapRender(true, { kind }))).toBe(r);
    }
  });

  it("a free availability on TAP_RENDER goes to done without a charge", () => {
    expect(tryOnReducer(ready(), tapRender(false, { kind: "free", renderId: "r9" }))).toMatchObject(
      {
        kind: "done",
        renderId: "r9",
        source: "lookup",
      },
    );
  });

  it("taps in other states are ignored", () => {
    const g = generating();
    expect(tryOnReducer(g, tapRender(true))).toBe(g);
    expect(tryOnReducer(initialTryOn, { type: "ACCEPT_NOTICE" })).toBe(initialTryOn);
  });
});

describe("tryOnReducer: redraw", () => {
  it("from done always confirms, even with the notice accepted; accept → generating with previous", () => {
    const d = done();
    const n = tryOnReducer(d, { type: "TAP_REDRAW", availability: READY_AV, noticeAccepted: true });
    expect(n).toMatchObject({ kind: "needs_notice", notice: false, cost: 13 });
    expect(tryOnReducer(n, { type: "ACCEPT_NOTICE" })).toMatchObject({
      kind: "generating",
      intent: { redraw: true },
      previous: { renderId: "r2", stale: false },
    });
    expect(tryOnReducer(n, { type: "DECLINE_NOTICE" })).toEqual(d);
  });

  it("from ready with a stale renderId behaves the same; without one it is ignored", () => {
    const r = ready(lk({ renderId: "old", stale: true }));
    const n = tryOnReducer(r, {
      type: "TAP_REDRAW",
      availability: READY_AV,
      noticeAccepted: false,
    });
    expect(n).toMatchObject({
      kind: "needs_notice",
      notice: true,
      previous: { renderId: "old", stale: true },
    });
    const none = ready();
    expect(
      tryOnReducer(none, { type: "TAP_REDRAW", availability: READY_AV, noticeAccepted: true }),
    ).toBe(none);
  });
});

describe("tryOnReducer: results", () => {
  it("DECLINE_NOTICE after a retry keeps seq from going backwards", () => {
    const f = failed(false);
    const n = tryOnReducer(f, {
      type: "TAP_RETRY",
      availability: READY_AV,
      noticeAccepted: false,
    });
    expect(n.kind).toBe("needs_notice");
    const back = tryOnReducer(n, { type: "DECLINE_NOTICE" });
    expect(back.kind).toBe("ready");
    expect(back.seq).toBe(f.seq);
    expect(back.seq).toBeGreaterThan(1);
  });

  it("done reached through RENDER_OK keeps a lookup that makes redraw ready", () => {
    const d = done();
    if (d.kind !== "done") throw new Error("expected done");
    expect(d.lookup).toEqual(lk());
    expect(aiRenderAvailability(loaded(), d.lookup, "redraw")).toMatchObject({ kind: "ready" });
  });

  it("RENDER_OK → done render; null renderId → blocked", () => {
    expect(done()).toMatchObject({ kind: "done", source: "render", renderId: "r2", cached: false });
    expect(
      run(
        [
          {
            type: "RENDER_OK",
            seq: 2,
            result: { renderId: null, cached: false, stale: false, notShown: [] },
          },
        ],
        generating(),
      ),
    ).toMatchObject({ kind: "blocked", reason: "nothing_to_draw" });
  });

  it("RENDER_FAILED maps blocking codes, others fail with details", () => {
    const codes: [string, string][] = [
      ["credits_exhausted", "out_of_credit"],
      ["welcome_pending", "welcome_pending"],
      ["ai_cap_reached", "cap_off"],
      ["not_configured", "not_configured"],
      ["tryon_off", "tryon_off"],
    ];
    for (const [code, reason] of codes) {
      expect(
        run([{ type: "RENDER_FAILED", seq: 2, code, status: 402, keyKept: false }], generating()),
      ).toMatchObject({ kind: "blocked", reason });
    }
    expect(failed(true)).toMatchObject({
      kind: "failed",
      phase: "render",
      code: "internal",
      status: 500,
      requestId: "q",
      keyKept: true,
    });
  });

  it("late results with a stale seq are ignored after OPEN for a new outfit", () => {
    const g = generating();
    const next = tryOnReducer(g, {
      type: "OPEN",
      selection: { itemIds: ["z"], characterId: "nu" },
    });
    expect(next).toMatchObject({ kind: "looking", seq: 3 });
    const ok: TryOnEvent & { type: "RENDER_OK" } = {
      type: "RENDER_OK",
      seq: 2,
      result: { renderId: "r", cached: false, stale: false, notShown: [] },
    };
    expect(tryOnReducer(next, ok)).toBe(next);
    expect(tryOnReducer(g, { ...ok, seq: 1 })).toBe(g);
    expect(
      tryOnReducer(g, { type: "RENDER_FAILED", seq: 1, code: "x", status: 500, keyKept: true }),
    ).toBe(g);
  });

  it("OPEN with the same selection while generating is ignored; CLOSE → idle", () => {
    const g = generating();
    expect(
      tryOnReducer(g, { type: "OPEN", selection: { itemIds: ["b", "a"], characterId: "nu" } }),
    ).toBe(g);
    for (const s of [initialTryOn, open(), ready(), g, done(), failed(true)]) {
      expect(tryOnReducer(s, { type: "CLOSE" }).kind).toBe("idle");
    }
  });
});

describe("tryOnReducer: retry", () => {
  const noCredit: RenderAvailability = { kind: "out_of_credit" };

  it("keyKept → generating with the same intent even when out of credit", () => {
    const f = failed(true);
    const g = tryOnReducer(f, { type: "TAP_RETRY", availability: noCredit, noticeAccepted: true });
    expect(g).toMatchObject({ kind: "generating", intent: { redraw: false }, cost: 13 });
  });

  it("keyKept still asks for the notice when it is not accepted", () => {
    const n = tryOnReducer(failed(true), {
      type: "TAP_RETRY",
      availability: noCredit,
      noticeAccepted: false,
    });
    expect(n).toMatchObject({ kind: "needs_notice", notice: true });
  });

  it("no key kept applies the availability like a new paid tap", () => {
    const f = failed(false);
    expect(
      tryOnReducer(f, { type: "TAP_RETRY", availability: noCredit, noticeAccepted: true }),
    ).toMatchObject({
      kind: "blocked",
      reason: "out_of_credit",
    });
    expect(
      tryOnReducer(f, { type: "TAP_RETRY", availability: READY_AV, noticeAccepted: true }),
    ).toMatchObject({
      kind: "generating",
    });
    expect(
      tryOnReducer(f, { type: "TAP_RETRY", availability: READY_AV, noticeAccepted: false }),
    ).toMatchObject({
      kind: "needs_notice",
      notice: true,
    });
  });
});

describe("tryOnReducer: only taps reach generating", () => {
  it("no non-tap event yields a new generating state", () => {
    const states: TryOnState[] = [
      initialTryOn,
      open(),
      ready(),
      tryOnReducer(ready(), tapRender(false)),
      generating(),
      done(),
      failed(true),
      failed(false),
      run([{ type: "LOOKUP_FAILED", seq: 1, code: "network" }], open()),
      ready(lk({ cost: 0 })),
    ];
    const ok = { renderId: "r", cached: false, stale: false, notShown: [] };
    const events: TryOnEvent[] = [
      { type: "OPEN", selection: sel },
      { type: "OPEN", selection: { itemIds: ["q"], characterId: "nam" } },
      { type: "CLOSE" },
      { type: "LOOKUP_OK", seq: 1, lookup: lk() },
      { type: "LOOKUP_OK", seq: 2, lookup: lk() },
      { type: "LOOKUP_FAILED", seq: 1, code: "x" },
      { type: "DECLINE_NOTICE" },
      { type: "RENDER_OK", seq: 2, result: ok },
      { type: "RENDER_FAILED", seq: 2, code: "x", status: 500, keyKept: true },
    ];
    for (const s of states) {
      for (const e of events) {
        const next = tryOnReducer(s, e);
        if (next.kind === "generating") expect(next).toBe(s);
      }
    }
  });
});
