import { describe, expect, it, vi } from "vitest";

import { AiAdminError, createHttpAiAdmin } from "./aiAdmin";
import type { AdminKeyProvider } from "@/features/admin/adminProviders";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const make = (res: () => Response | Promise<Response>, auth = {}) => {
  const fetchFn = vi.fn(async () => res());
  return { fetchFn, client: createHttpAiAdmin(fetchFn as unknown as typeof fetch, "/api", auth) };
};
const failure = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x) => x,
  );
  expect(e).toBeInstanceOf(AiAdminError);
  return e as AiAdminError;
};
const call = (fetchFn: ReturnType<typeof vi.fn>, i = 0) =>
  fetchFn.mock.calls[i] as unknown as [string, RequestInit];

describe("createHttpAiAdmin", () => {
  it("me GETs /api/auth/me with the bearer and returns {id,email,role}", async () => {
    const me = { id: "u1", email: null, role: "owner" };
    const { fetchFn, client } = make(() => json(me), { getToken: async () => "tok" });
    expect(await client.me()).toEqual(me);
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/auth/me");
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok");
    expect(init).toMatchObject({
      redirect: "manual",
      credentials: "same-origin",
      cache: "no-store",
    });
  });

  it("me accepts role admin", async () => {
    const me = { id: "u1", email: null, role: "admin" };
    expect(await make(() => json(me)).client.me()).toEqual(me);
  });

  it("me rejects a body without a valid role", async () => {
    const e = await failure(
      make(() => json({ id: "u1", email: null, role: "superuser" })).client.me(),
    );
    expect(e.code).toBe("internal");
    await failure(make(() => json({ settings: null })).client.me());
  });

  it("listKeys GETs /api/admin/ai-keys and rejects malformed entries", async () => {
    const keys = [{ provider: "gemini", keyHint: "••••abcd", updatedAt: "2026-12-01T00:00:00Z" }];
    const { fetchFn, client } = make(() => json({ keys }));
    expect(await client.listKeys()).toEqual(keys);
    expect(call(fetchFn)[0]).toBe("/api/admin/ai-keys");
    const badKeys = make(() =>
      json({ keys: [{ provider: "evil", keyHint: "x", updatedAt: "y" }] }),
    );
    expect((await failure(badKeys.client.listKeys())).code).toBe("internal");
  });

  it("putKey PUTs exactly {apiKey} and returns keyHint", async () => {
    const { fetchFn, client } = make(() => json({ ok: true, keyHint: "••••wxyz" }));
    expect(await client.putKey("gemini", "k".repeat(24))).toBe("••••wxyz");
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/admin/ai-keys/gemini");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(JSON.stringify({ apiKey: "k".repeat(24) }));
  });

  it("putKey/testKey refuse a provider outside the list without calling fetch", async () => {
    const { fetchFn, client } = make(() => json({ ok: true }));
    const evil = "../x" as AdminKeyProvider;
    expect((await failure(client.putKey(evil, "k"))).code).toBe("invalid_provider");
    expect((await failure(client.testKey(evil))).code).toBe("invalid_provider");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("testKey POSTs exactly {} and resolves on {ok:true}", async () => {
    const { fetchFn, client } = make(() => json({ ok: true }));
    await client.testKey("gemini");
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/admin/ai-keys/gemini/test");
    expect(init.method).toBe("POST");
    expect(init.body).toBe("{}");
    await failure(make(() => json({ ok: false })).client.testKey("gemini"));
  });

  it("spend GETs /api/admin/spend and validates the integer fields", async () => {
    const s = {
      period: "2026-12",
      capMicroUsd: 20_000_000,
      spentMicroUsd: 3_500_000,
      remainingMicroUsd: 16_500_000,
      priceVersion: "v1",
    };
    const { fetchFn, client } = make(() => json(s));
    expect(await client.spend()).toEqual({
      period: "2026-12",
      capMicroUsd: 20_000_000,
      spentMicroUsd: 3_500_000,
      remainingMicroUsd: 16_500_000,
    });
    expect(call(fetchFn)[0]).toBe("/api/admin/spend");
    await failure(make(() => json({ ...s, spentMicroUsd: 1.5 })).client.spend());
  });

  it("maps error envelopes, network failures and auth loss", async () => {
    const err = (code: string, status: number, requestId?: string) =>
      make(() => json({ error: { code, requestId } }, status)).client.spend();
    expect(await failure(err("forbidden", 403))).toMatchObject({ status: 403, code: "forbidden" });
    expect((await failure(err("not_configured", 404))).code).toBe("not_configured");
    expect((await failure(err("invalid_key_format", 400))).code).toBe("invalid_key_format");
    expect(await failure(err("weird_code", 500, "req-1"))).toMatchObject({
      code: "internal",
      requestId: "req-1",
    });
    const down = createHttpAiAdmin((async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch);
    expect((await failure(down.spend())).code).toBe("network");
    expect(
      (await failure(make(() => new Response("<html>", { status: 502 })).client.spend())).code,
    ).toBe("internal");
  });

  const ID = "0b9d3c52-7a4e-4f0b-8c1d-2e6f9a1b3c4d";

  it("getGrantSettings GETs /api/admin/credits/settings and validates ints", async () => {
    const body = { welcomeAmount: 300, monthlyAmount: 100, updatedAt: "2026-12-01T00:00:00Z" };
    const { fetchFn, client } = make(() => json(body));
    expect(await client.getGrantSettings()).toEqual(body);
    expect(call(fetchFn)[0]).toBe("/api/admin/credits/settings");
    expect(call(fetchFn)[1].method).toBe("GET");
    const frac = make(() => json({ ...body, welcomeAmount: 1.5 }));
    expect((await failure(frac.client.getGrantSettings())).code).toBe("internal");
  });

  it("putGrantSettings PUTs exactly {welcomeAmount, monthlyAmount}", async () => {
    const body = { welcomeAmount: 300, monthlyAmount: 120, updatedAt: "t" };
    const { fetchFn, client } = make(() => json(body));
    expect(await client.putGrantSettings({ welcomeAmount: 300, monthlyAmount: 120 })).toEqual(body);
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/admin/credits/settings");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(JSON.stringify({ welcomeAmount: 300, monthlyAmount: 120 }));
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
  });

  it("listPending GETs /api/admin/credits/pending and rejects malformed rows", async () => {
    const accounts = [{ userId: ID, amount: 300, createdAt: "2026-12-01T00:00:00Z" }];
    const { fetchFn, client } = make(() => json({ accounts }));
    expect(await client.listPending()).toEqual(accounts);
    expect(call(fetchFn)[0]).toBe("/api/admin/credits/pending");
    const badRow = make(() => json({ accounts: [{ userId: ID, amount: "3", createdAt: "x" }] }));
    expect((await failure(badRow.client.listPending())).code).toBe("internal");
    expect((await failure(make(() => json({})).client.listPending())).code).toBe("internal");
  });

  it("approvePending POSTs with no body and accepts approved and already_approved", async () => {
    for (const status of ["approved", "already_approved"]) {
      const { fetchFn, client } = make(() =>
        json({ status, userId: ID, amount: 300, approvedAt: "t" }),
      );
      expect(await client.approvePending(ID)).toEqual({ status, amount: 300 });
      const [url, init] = call(fetchFn);
      expect(url).toBe(`/api/admin/credits/pending/${ID}/approve`);
      expect(init.method).toBe("POST");
      expect(init.body).toBeUndefined();
      expect(new Headers(init.headers).has("Content-Type")).toBe(false);
    }
    const weird = make(() => json({ status: "maybe", amount: 300 }));
    expect((await failure(weird.client.approvePending(ID))).code).toBe("internal");
  });

  it("addCredits POSTs exactly {amount, requestKey}; 201 and 200 replay both resolve", async () => {
    const grant = { id: "g", userId: ID, amount: 40, createdAt: "t" };
    const created = make(() => json({ grant }, 201));
    expect(await created.client.addCredits(ID, 40, "key-1")).toEqual({ amount: 40, replay: false });
    const [url, init] = call(created.fetchFn);
    expect(url).toBe(`/api/admin/credits/users/${ID}/grants`);
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ amount: 40, requestKey: "key-1" }));
    const replay = make(() => json({ grant, replay: true }));
    expect(await replay.client.addCredits(ID, 40, "key-1")).toEqual({ amount: 40, replay: true });
  });

  it("approvePending/addCredits refuse a non-canonical or nil user id without calling fetch", async () => {
    const { fetchFn, client } = make(() => json({}));
    for (const id of [ID.toUpperCase(), "../x", "00000000-0000-0000-0000-000000000000"]) {
      expect((await failure(client.approvePending(id))).code).toBe("invalid_input");
      expect((await failure(client.addCredits(id, 1, "k"))).code).toBe("invalid_input");
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("maps invalid_input, unknown_user and grant_key_mismatch", async () => {
    for (const [code, status] of [
      ["invalid_input", 400],
      ["unknown_user", 404],
      ["grant_key_mismatch", 409],
    ] as const) {
      const { client } = make(() => json({ error: { code } }, status));
      expect(await failure(client.addCredits(ID, 1, "k"))).toMatchObject({ status, code });
    }
  });

  it("listCharacters parses ready and not-ready characters", async () => {
    const characters = [
      {
        id: "nu",
        version: 2,
        ready: true,
        promptVersion: "p",
        generatedPromptVersion: "p",
        updatedAt: "2026-12-10T10:00:00Z",
      },
      {
        id: "nam",
        version: null,
        ready: false,
        promptVersion: "p",
        generatedPromptVersion: null,
        updatedAt: null,
      },
    ];
    const { fetchFn, client } = make(() => json({ characters }));
    expect(await client.listCharacters()).toEqual([
      { id: "nu", version: 2, ready: true, updatedAt: "2026-12-10T10:00:00Z" },
      { id: "nam", version: null, ready: false, updatedAt: null },
    ]);
    expect(call(fetchFn)[0]).toBe("/api/admin/characters");
  });

  it("listCharacters rejects a bad body or field", async () => {
    for (const body of [
      {},
      { characters: [{ id: "evil", version: null, ready: false, updatedAt: null }] },
      { characters: [{ id: "nu", version: 1.5, ready: true, updatedAt: null }] },
      { characters: [{ id: "nu", version: 1, ready: "yes", updatedAt: null }] },
    ])
      expect((await failure(make(() => json(body)).client.listCharacters())).code).toBe("internal");
  });

  it("generateCharacter POSTs the exact path with no body and no Content-Type", async () => {
    const result = { id: "nam", version: 1, ready: true, updatedAt: "2026-12-13T03:00:00Z" };
    const { fetchFn, client } = make(() => json(result));
    expect(await client.generateCharacter("nam")).toEqual(result);
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/admin/characters/nam/generate");
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
  });

  it("generateCharacter rejects an unknown id before any request and a malformed result", async () => {
    const { fetchFn, client } = make(() => json({ id: "nu", version: 1, ready: false }));
    expect((await failure(client.generateCharacter("../x"))).code).toBe("invalid_input");
    expect(fetchFn).not.toHaveBeenCalled();
    expect((await failure(client.generateCharacter("nu"))).code).toBe("internal");
  });

  it("maps character route errors to codes", async () => {
    for (const [code, status] of [
      ["conflict", 409],
      ["ai_cap_reached", 503],
      ["ai_busy", 503],
      ["photos_unavailable", 503],
      ["character_store_failed", 502],
      ["forbidden", 403],
    ] as const) {
      const { client } = make(() => json({ error: { code } }, status));
      expect(await failure(client.generateCharacter("nu"))).toMatchObject({ status, code });
    }
  });
  describe("listAudit", () => {
    const e = (id: unknown = "12", o: object = {}) => ({
      id,
      createdAt: "2026-12-13T10:00:00Z",
      actorUserId: "a",
      action: "welcome.approved",
      targetUserId: "t",
      oldValue: null,
      newValue: { amount: 300 },
      ...o,
    });
    it("GET /admin/audit, no query on first page, ?before=<id> on next", async () => {
      const body = { entries: [e("12"), e("11", { targetUserId: null })], nextBefore: "11" };
      const { fetchFn, client } = make(() => json(body));
      expect(await client.listAudit()).toEqual(body);
      expect(call(fetchFn)[0]).toBe("/api/admin/audit");
      expect(call(fetchFn)[1].method).toBe("GET");
      await client.listAudit("11");
      expect(call(fetchFn, 1)[0]).toBe("/api/admin/audit?before=11");
    });
    it("malformed page throws internal", async () => {
      for (const body of [
        {},
        { entries: {}, nextBefore: null },
        { entries: [e(12)], nextBefore: null },
        { entries: [e("012")], nextBefore: null },
        { entries: [e("12", { createdAt: "nope" })], nextBefore: null },
        { entries: [e("12", { newValue: "x" })], nextBefore: null },
        { entries: [e("12", { targetUserId: 5 })], nextBefore: null },
        { entries: [], nextBefore: 5 },
        { entries: [], nextBefore: "x1" },
        { entries: [] },
      ])
        expect((await failure(make(() => json(body)).client.listAudit())).code).toBe("internal");
    });
    it("non-digit before is rejected without a request", async () => {
      const { fetchFn, client } = make(() => json({ entries: [], nextBefore: null }));
      for (const b of ["", "0", "1&limit=9", "-1", "1234567890123456789"])
        expect((await failure(client.listAudit(b))).code).toBe("invalid_input");
      expect(fetchFn).not.toHaveBeenCalled();
    });
  });

  describe("accounts", () => {
    const UID = "11111111-1111-4111-8111-111111111111";
    const acc = (o: object = {}) => ({
      userId: UID,
      email: null,
      firstSeenOn: "2026-12-01",
      lastActiveOn: "2026-12-10",
      itemCount: 3,
      photoCount: 2,
      photoCap: 500,
      renderCount: 1,
      renderBytes: 2048,
      credits: { monthly: 5, lasting: 6, total: 11 },
      welcome: "pending",
      aiNoticeAccepted: null,
      ...o,
    });
    it("listAccounts builds /admin/accounts, ?cursor=... and drops unknown fields", async () => {
      const body = {
        accounts: [acc({ driveFileId: "d", itemId: "i", photoId: "p" })],
        nextCursor: "abc_-1",
      };
      const { fetchFn, client } = make(() => json(body));
      const page = await client.listAccounts();
      expect(call(fetchFn)[0]).toBe("/api/admin/accounts");
      expect(page).toEqual({ accounts: [acc()], nextCursor: "abc_-1" });
      expect(JSON.stringify(page)).not.toMatch(/driveFileId|itemId|photoId/);
      await client.listAccounts("abc_-1");
      expect(call(fetchFn, 1)[0]).toBe("/api/admin/accounts?cursor=abc_-1");
    });
    it("listAccounts accepts a null nextCursor and rejects a bad cursor without a request", async () => {
      const { fetchFn, client } = make(() => json({ accounts: [], nextCursor: null }));
      expect((await client.listAccounts()).nextCursor).toBeNull();
      fetchFn.mockClear();
      expect((await failure(client.listAccounts("a&b"))).code).toBe("invalid_input");
      expect(fetchFn).not.toHaveBeenCalled();
    });
    it("listAccounts rejects a bad shape as internal", async () => {
      const { credits: _c, ...noCredits } = acc();
      for (const body of [
        {},
        { accounts: [acc()] },
        { accounts: [noCredits], nextCursor: null },
        { accounts: [acc({ itemCount: 1.5 })], nextCursor: null },
        { accounts: [acc({ welcome: "x" })], nextCursor: null },
        { accounts: [acc({ userId: "nope" })], nextCursor: null },
        { accounts: [], nextCursor: 5 },
      ])
        expect((await failure(make(() => json(body)).client.listAccounts())).code).toBe("internal");
    });
    it("getAccount rejects a non-uuid before any fetch", async () => {
      const { fetchFn, client } = make(() => json({}));
      for (const id of [
        "x",
        "00000000-0000-0000-0000-000000000000",
        UID.toUpperCase().replace(/1/g, "A"),
      ])
        expect((await failure(client.getAccount(id))).code).toBe("invalid_input");
      expect(fetchFn).not.toHaveBeenCalled();
    });
    it("getAccount parses grants, drops unknown keys, maps 404 to not_found", async () => {
      const grant = {
        bucket: "monthly",
        amount: 60,
        period: "2026-12",
        approvedAt: "2026-12-01T00:00:00.000Z",
        createdAt: "2026-12-01T00:00:00.000Z",
      };
      const { fetchFn, client } = make(() =>
        json({
          account: acc({ photoUrl: "u" }),
          grants: [{ ...grant, id: "g1", driveFileId: "d" }],
        }),
      );
      const d = await client.getAccount(UID);
      expect(call(fetchFn)[0]).toBe(`/api/admin/accounts/${UID}`);
      expect(d).toEqual({ account: acc(), grants: [grant] });
      const nf = make(() => json({ error: { code: "not_found" } }, 404));
      expect((await failure(nf.client.getAccount(UID))).code).toBe("not_found");
      for (const body of [
        { account: acc() },
        { account: acc(), grants: [{ ...grant, bucket: "x" }] },
        { grants: [] },
      ])
        expect((await failure(make(() => json(body)).client.getAccount(UID))).code).toBe(
          "internal",
        );
    });
  });

  describe("deletion (F-1204.2)", () => {
    const UID = "11111111-1111-4111-8111-111111111111";
    const view = (o: object = {}) => ({
      counts: { items: 3, photos: 2, renders: 1, renderBytes: 2048 },
      protected: null,
      confirmIdentifier: "me@example.com",
      deletion: null,
      ...o,
    });
    const job = {
      state: "scheduled",
      scheduledAt: "2026-12-14T20:00:00.000Z",
      purgeAfter: "2026-12-21T20:00:00.000Z",
      finishedAt: null,
    };
    it("getDeletion GETs the path, parses, and drops unknown keys", async () => {
      const { fetchFn, client } = make(() =>
        json({ ...view({ deletion: { ...job, id: "9" } }), driveFileId: "d" }),
      );
      const d = await client.getDeletion(UID);
      expect(call(fetchFn)[0]).toBe(`/api/admin/accounts/${UID}/deletion`);
      expect(call(fetchFn)[1].method).toBe("GET");
      expect(d).toEqual(view({ deletion: job }));
      expect(JSON.stringify(d)).not.toMatch(/driveFileId|"id"/);
    });
    it("getDeletion rejects a non-uuid or nil id before any fetch", async () => {
      const { fetchFn, client } = make(() => json(view()));
      for (const id of ["x", "00000000-0000-0000-0000-000000000000"])
        expect((await failure(client.getDeletion(id))).code).toBe("invalid_input");
      expect(fetchFn).not.toHaveBeenCalled();
    });
    it("getDeletion maps a bad shape to internal", async () => {
      for (const body of [
        {},
        view({ counts: { items: -1, photos: 0, renders: 0, renderBytes: 0 } }),
        view({ protected: "root" }),
        view({ confirmIdentifier: "" }),
        view({ deletion: { ...job, state: "x" } }),
        view({ deletion: { ...job, purgeAfter: "nope" } }),
      ])
        expect((await failure(make(() => json(body)).client.getDeletion(UID))).code).toBe(
          "internal",
        );
    });
    it("scheduleDeletion PUTs {confirm}; 201 is replay false, 200 replay true", async () => {
      const a = make(() =>
        json({ status: "scheduled", purgeAfter: job.purgeAfter, replay: false }, 201),
      );
      expect(await a.client.scheduleDeletion(UID, "me@example.com")).toEqual({
        purgeAfter: job.purgeAfter,
        replay: false,
      });
      const [url, init] = call(a.fetchFn);
      expect(url).toBe(`/api/admin/accounts/${UID}/deletion`);
      expect(init.method).toBe("PUT");
      expect(JSON.parse(init.body as string)).toEqual({ confirm: "me@example.com" });
      const b = make(() =>
        json({ status: "scheduled", state: "purging", purgeAfter: job.purgeAfter, replay: true }),
      );
      expect((await b.client.scheduleDeletion(UID, "x")).replay).toBe(true);
    });
    it("scheduleDeletion maps confirm_mismatch and account_protected (reason kept)", async () => {
      const m = make(() => json({ error: { code: "confirm_mismatch" } }, 400));
      expect(await failure(m.client.scheduleDeletion(UID, "x"))).toMatchObject({
        status: 400,
        code: "confirm_mismatch",
      });
      const p = make(() => json({ error: { code: "account_protected", reason: "admin" } }, 403));
      expect(await failure(p.client.scheduleDeletion(UID, "x"))).toMatchObject({
        status: 403,
        code: "account_protected",
        reason: "admin",
      });
      const bad = make(() => json({ status: "scheduled", purgeAfter: "x", replay: false }));
      expect((await failure(bad.client.scheduleDeletion(UID, "x"))).code).toBe("internal");
    });
    it("cancelDeletion DELETEs; cancelled and not_scheduled; 409 deletion_too_late", async () => {
      const a = make(() => json({ status: "cancelled" }));
      expect(await a.client.cancelDeletion(UID)).toEqual({ status: "cancelled" });
      expect(call(a.fetchFn)[1].method).toBe("DELETE");
      expect(call(a.fetchFn)[0]).toBe(`/api/admin/accounts/${UID}/deletion`);
      const b = make(() => json({ status: "not_scheduled" }));
      expect(await b.client.cancelDeletion(UID)).toEqual({ status: "not_scheduled" });
      const c = make(() => json({ error: { code: "deletion_too_late" } }, 409));
      expect(await failure(c.client.cancelDeletion(UID))).toMatchObject({
        status: 409,
        code: "deletion_too_late",
      });
      expect(
        (await failure(make(() => json({ status: "x" })).client.cancelDeletion(UID))).code,
      ).toBe("internal");
    });
  });

  describe("ai config", () => {
    const VIEW = {
      prices: { photo_fill: 5, suggest: 3, outfit_render: 13 },
      capMicroUsd: 20_000_000,
      capCeilingMicroUsd: 20_000_000,
      priceMax: 100,
      tryOnEnabled: true,
      updatedAt: "2026-12-13T00:00:00.000Z",
      canRaiseCap: false,
    };
    it("getAiConfig returns the typed view; rejects a missing price, a string cap, a non-boolean tryOnEnabled or canRaiseCap", async () => {
      const { fetchFn, client } = make(() => json(VIEW));
      expect(await client.getAiConfig()).toEqual(VIEW);
      expect(call(fetchFn)[0]).toBe("/api/admin/ai-config");
      expect(call(fetchFn)[1].method).toBe("GET");
      const bads = [
        { ...VIEW, prices: { photo_fill: 5, suggest: 3 } },
        { ...VIEW, capMicroUsd: "20000000" },
        { ...VIEW, tryOnEnabled: "yes" },
        { ...VIEW, canRaiseCap: 1 },
        { ...VIEW, updatedAt: 5 },
        { ...VIEW, priceMax: 1.5 },
      ];
      for (const b of bads) {
        expect((await failure(make(() => json(b)).client.getAiConfig())).code).toBe("internal");
      }
    });
    it("putAiConfig PUTs exactly {prices, capMicroUsd, tryOnEnabled} as JSON with no extra keys and returns the parsed view", async () => {
      const { fetchFn, client } = make(() => json(VIEW));
      const input = {
        prices: { photo_fill: 5, suggest: 3, outfit_render: 13 },
        capMicroUsd: 10_000_000,
        tryOnEnabled: false,
        extra: "x",
      };
      expect(await client.putAiConfig(input)).toEqual(VIEW);
      const [url, init] = call(fetchFn);
      expect(url).toBe("/api/admin/ai-config");
      expect(init.method).toBe("PUT");
      expect(JSON.parse(init.body as string)).toEqual({
        prices: { photo_fill: 5, suggest: 3, outfit_render: 13 },
        capMicroUsd: 10_000_000,
        tryOnEnabled: false,
      });
    });
    it("400 invalid_input keeps field and reason on AiAdminError; a non-string field is dropped; 403 gives code forbidden", async () => {
      const input = VIEW;
      const e = await failure(
        make(() =>
          json(
            { error: { code: "invalid_input", field: "prices.suggest", reason: "priceInvalid" } },
            400,
          ),
        ).client.putAiConfig(input),
      );
      expect(e).toMatchObject({
        status: 400,
        code: "invalid_input",
        field: "prices.suggest",
        reason: "priceInvalid",
      });
      const d = await failure(
        make(() =>
          json({ error: { code: "invalid_input", field: 5, reason: {} } }, 400),
        ).client.putAiConfig(input),
      );
      expect(d.field).toBeUndefined();
      expect(d.reason).toBeUndefined();
      const f = await failure(
        make(() => json({ error: { code: "forbidden" } }, 403)).client.putAiConfig(input),
      );
      expect(f).toMatchObject({ status: 403, code: "forbidden" });
    });
  });
});
