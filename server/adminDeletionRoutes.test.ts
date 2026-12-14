// @vitest-environment node
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import {
  DELETION_PREVIEW_FIELDS,
  handleAdminDeletion,
  parseDeletionBody,
  toDeletionView,
} from "./adminDeletionRoutes.js";

const CALLER = "11111111-1111-4111-8111-111111111111";
const TARGET = "22222222-2222-4222-8222-222222222222";

const previewOf = (over: Record<string, unknown> = {}) => ({
  account: {
    itemCount: 3,
    photoCount: 4,
    renderCount: 2,
    renderBytes: 1000,
    driveFileId: "DRIVE1",
    itemId: "ITEM1",
    name: "secret name",
  },
  protected: null,
  confirmIdentifier: "me@example.com",
  job: null,
  ...over,
});

function makeEngine() {
  return {
    preview: vi.fn(async (): Promise<unknown> => previewOf()),
    schedule: vi.fn(async (): Promise<Record<string, unknown>> => ({
      status: "scheduled",
      purgeAfter: "2026-12-21T20:00:00.000Z",
    })),
    cancel: vi.fn(async (): Promise<Record<string, unknown>> => ({ status: "cancelled" })),
  };
}

function run(
  over: {
    method?: string;
    body?: unknown;
    rawBody?: string;
    isAdmin?: boolean;
    engine?: unknown;
    target?: string;
  } = {},
) {
  const method = over.method ?? "GET";
  const text = over.rawBody ?? (over.body === undefined ? "" : JSON.stringify(over.body));
  const req = Object.assign(Readable.from(text === "" ? [] : [Buffer.from(text)]), {
    method,
    headers: { "content-type": "application/json", "content-length": String(text.length) },
  });
  const res = {
    statusCode: 0,
    body: "",
    setHeader() {},
    writeHead(c: number) {
      this.statusCode = c;
      return this;
    },
    end(b: string) {
      this.body = b;
    },
  };
  const engine = "engine" in over ? over.engine : makeEngine();
  const logs: Record<string, unknown>[] = [];
  const p = handleAdminDeletion(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse,
    {
      parts: ["", "api", "admin", "accounts", over.target ?? TARGET, "deletion"],
      userId: CALLER,
      ownerSub: null,
      isAdmin: over.isAdmin ?? true,
      accountDeletion: engine as never,
      id: "r1",
      log: (e) => logs.push(e),
    },
  );
  return {
    p,
    res,
    logs,
    engine: engine as ReturnType<typeof makeEngine>,
    json: () => JSON.parse(res.body),
  };
}

describe("parseDeletionBody", () => {
  it("ok; missing confirm, number, empty, 321 chars, extra key, array, null -> invalid", () => {
    expect(parseDeletionBody({ confirm: "a@b.c" })).toEqual({
      ok: true,
      value: { confirm: "a@b.c" },
    });
    expect(parseDeletionBody({ confirm: "x".repeat(320) }).ok).toBe(true);
    for (const bad of [
      {},
      { confirm: 5 },
      { confirm: "" },
      { confirm: "x".repeat(321) },
      [],
      null,
      "s",
    ]) {
      expect(parseDeletionBody(bad).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(parseDeletionBody({ confirm: "a", extra: 1 })).toEqual({
      ok: false,
      field: "extra",
      reason: "unknown",
    });
  });
});

describe("handleAdminDeletion guards", () => {
  it("canAdmin false -> 403, engine not called", async () => {
    const r = run({ isAdmin: false });
    await r.p;
    expect(r.res.statusCode).toBe(403);
    expect(r.engine.preview).not.toHaveBeenCalled();
  });

  it("engine null -> 503; engine throws -> 503 db_unavailable", async () => {
    const a = run({ engine: null });
    await a.p;
    expect(a.res.statusCode).toBe(503);
    const e = makeEngine();
    e.preview.mockRejectedValue(new Error("boom"));
    const b = run({ engine: e });
    await b.p;
    expect(b.res.statusCode).toBe(503);
    expect(b.res.body).toContain("db_unavailable");
  });

  it("bad userId and the nil uuid -> 400 before the engine", async () => {
    for (const target of [
      "nope",
      "00000000-0000-0000-0000-000000000000",
      "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
    ]) {
      const r = run({ target });
      await r.p;
      expect(r.res.statusCode, target).toBe(400);
      expect(r.json().error).toMatchObject({ code: "invalid_input", field: "userId" });
      expect(r.engine.preview).not.toHaveBeenCalled();
    }
  });

  it("log lines carry no uuid or email", async () => {
    const r = run({ method: "PUT", body: { confirm: "me@example.com" } });
    await r.p;
    const text = JSON.stringify(r.logs);
    expect(text).not.toContain(TARGET);
    expect(text).not.toContain(CALLER);
    expect(text).not.toContain("example.com");
    expect(r.logs[0]).toEqual({
      event: "admin_deletion",
      id: "r1",
      action: "schedule",
      code: "scheduled",
    });
  });
});

describe("GET", () => {
  it("preview null -> 404; called with the caller as actor and origin admin", async () => {
    const e = makeEngine();
    e.preview.mockResolvedValue(null);
    const r = run({ engine: e });
    await r.p;
    expect(r.res.statusCode).toBe(404);
    expect(e.preview).toHaveBeenCalledWith(TARGET, { actorUserId: CALLER, origin: "admin" });
  });

  it("response keys equal DELETION_PREVIEW_FIELDS; extras are dropped", async () => {
    const e = makeEngine();
    e.preview.mockResolvedValue(
      previewOf({
        job: {
          state: "scheduled",
          scheduledAt: "2026-12-14T20:00:00.000Z",
          purgeAfter: "2026-12-21T20:00:00.000Z",
          finishedAt: null,
          counts: { items: 3 },
          id: "9",
        },
      }),
    );
    const r = run({ engine: e });
    await r.p;
    expect(r.res.statusCode).toBe(200);
    const body = r.json();
    expect(Object.keys(body).sort()).toEqual([...DELETION_PREVIEW_FIELDS].sort());
    expect(body.counts).toEqual({ items: 3, photos: 4, renders: 2, renderBytes: 1000 });
    expect(Object.keys(body.deletion).sort()).toEqual(
      ["finishedAt", "purgeAfter", "scheduledAt", "state"].sort(),
    );
    for (const leak of ["DRIVE1", "ITEM1", "secret name", '"id"']) {
      expect(r.res.body).not.toContain(leak);
    }
    expect(toDeletionView(previewOf())).toEqual({
      counts: { items: 3, photos: 4, renders: 2, renderBytes: 1000 },
      protected: null,
      confirmIdentifier: "me@example.com",
      deletion: null,
    });
  });
});

describe("PUT", () => {
  const put = (body: unknown, engine = makeEngine()) => run({ method: "PUT", body, engine });

  it("scheduled -> 201 replay false; the engine gets the typed string, the caller and origin admin", async () => {
    const r = put({ confirm: " Me@Example.com " });
    await r.p;
    expect(r.res.statusCode).toBe(201);
    expect(r.json()).toEqual({
      status: "scheduled",
      purgeAfter: "2026-12-21T20:00:00.000Z",
      replay: false,
    });
    expect(r.engine.schedule).toHaveBeenCalledWith(TARGET, {
      actorUserId: CALLER,
      origin: "admin",
      confirm: " Me@Example.com ",
    });
  });

  it("already_scheduled -> 200 replay true with the state", async () => {
    const e = makeEngine();
    e.schedule.mockResolvedValue({
      status: "already_scheduled",
      state: "purging",
      purgeAfter: "2026-12-21T20:00:00.000Z",
    });
    const r = put({ confirm: "x" }, e);
    await r.p;
    expect(r.res.statusCode).toBe(200);
    expect(r.json()).toEqual({
      status: "scheduled",
      state: "purging",
      purgeAfter: "2026-12-21T20:00:00.000Z",
      replay: true,
    });
  });

  it("protected owner/self/admin -> 403 account_protected with the reason", async () => {
    for (const reason of ["owner", "self", "admin"]) {
      const e = makeEngine();
      e.schedule.mockResolvedValue({ status: "protected", reason });
      const r = put({ confirm: "x" }, e);
      await r.p;
      expect(r.res.statusCode).toBe(403);
      expect(r.json().error).toMatchObject({ code: "account_protected", reason });
    }
  });

  it("confirm_mismatch -> 400; not_found -> 404", async () => {
    const e = makeEngine();
    e.schedule.mockResolvedValue({ status: "confirm_mismatch" });
    const a = put({ confirm: "x" }, e);
    await a.p;
    expect(a.res.statusCode).toBe(400);
    expect(a.json().error.code).toBe("confirm_mismatch");
    e.schedule.mockResolvedValue({ status: "not_found" });
    const b = put({ confirm: "x" }, e);
    await b.p;
    expect(b.res.statusCode).toBe(404);
  });

  it("invalid bodies -> 400 invalid_input and the engine is not called", async () => {
    for (const body of [
      {},
      { confirm: 1 },
      { confirm: "" },
      { confirm: "x".repeat(321) },
      { confirm: "a", z: 1 },
    ]) {
      const r = put(body);
      await r.p;
      expect(r.res.statusCode).toBe(400);
      expect(r.json().error).toMatchObject({ code: "invalid_input" });
      expect(r.engine.schedule).not.toHaveBeenCalled();
    }
    const bad = run({ method: "PUT", rawBody: "{not json" });
    await bad.p;
    expect(bad.res.statusCode).toBe(400);
    expect(bad.engine.schedule).not.toHaveBeenCalled();
  });
});

describe("DELETE", () => {
  it("cancelled / not_scheduled -> 200; too_late -> 409", async () => {
    const e = makeEngine();
    const a = run({ method: "DELETE", engine: e });
    await a.p;
    expect(a.res.statusCode).toBe(200);
    expect(a.json()).toEqual({ status: "cancelled" });
    expect(e.cancel).toHaveBeenCalledWith(TARGET, { actorUserId: CALLER });
    e.cancel.mockResolvedValue({ status: "not_scheduled" });
    const b = run({ method: "DELETE", engine: e });
    await b.p;
    expect(b.json()).toEqual({ status: "not_scheduled" });
    e.cancel.mockResolvedValue({ status: "too_late" });
    const c = run({ method: "DELETE", engine: e });
    await c.p;
    expect(c.res.statusCode).toBe(409);
    expect(c.json().error.code).toBe("deletion_too_late");
  });
});
