// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { headerAuth, OWNER_A, OWNER_B } from "../test/auth.js";
import { fakePool } from "../test/fake-pool.js";
import { handleAdminCharacters } from "./characterRoutes.js";
import { buildCharacterPrompt } from "./characters.js";
import { importKek } from "./crypto.js";
import { OPENAI_GENERATIONS_URL } from "./openai.js";
import { SHARED_IMAGE } from "./shared.js";

const servers: http.Server[] = [];
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
});

const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const u24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
function webp(w: number, h: number): Uint8Array {
  const head = [
    ..."RIFF".split("").map((c) => c.charCodeAt(0)),
    ...le32(56),
    ..."WEBPVP8X".split("").map((c) => c.charCodeAt(0)),
    ...le32(10),
    0,
    0,
    0,
    0,
    ...u24(w - 1),
    ...u24(h - 1),
  ];
  const out = new Uint8Array(64);
  out.set(head);
  return out;
}
const GOOD_BODY = () =>
  JSON.stringify({ data: [{ b64_json: Buffer.from(webp(1024, 1536)).toString("base64") }] });

type Row = { id: string; version: number; promptVersion: number; updatedAt: string };

async function spinUp(
  over: {
    rows?: Row[];
    commit?: (c: any) => Promise<any>;
    appKeysOpen?: () => Promise<any>;
    reserve?: () => Promise<any>;
    providerFetch?: (url: string, init: RequestInit) => Promise<Response>;
    createFile?: () => Promise<any>;
    noDrive?: boolean;
    pgRows?: unknown[];
  } = {},
) {
  const rows = over.rows ?? [];
  const calls: string[] = [];
  const providerFetch = vi.fn(
    over.providerFetch ??
      (async (_url: string, _init: RequestInit) => new Response(GOOD_BODY(), { status: 200 })),
  );
  const store = {
    list: vi.fn(async () => rows),
    currentVersion: vi.fn(async (id: string) => rows.find((r) => r.id === id)?.version ?? null),
    commit: vi.fn(
      over.commit ??
        (async (c: any) => ({
          ok: true,
          version: (c.expectedVersion ?? 0) + 1,
          updatedAt: "2026-12-12T00:00:00.000Z",
        })),
    ),
  };
  const appKeys = {
    open: vi.fn(
      over.appKeysOpen ??
        (async () => {
          calls.push("open");
          return { ok: true, key: "sk-test-key-0123456789abcdef" };
        }),
    ),
  };
  const spend = {
    reserve: vi.fn(
      over.reserve ??
        (async () => {
          calls.push("reserve");
          return { status: "reserved", spendId: "spend-1" };
        }),
    ),
    settle: vi.fn(async () => {
      calls.push("settle");
    }),
  };
  const drive = {
    createFile: vi.fn(
      over.createFile ??
        (async () => {
          calls.push("createFile");
          return { id: "newFile0123456789", size: 64, mimeType: "image/webp" };
        }),
    ),
    deleteFile: vi.fn(async () => {}),
    getMedia: vi.fn(),
  };
  const app = createApp({
    pool: fakePool({ query: async () => ({ rows: over.pgRows ?? [] }) }) as any,
    distDir: "/tmp",
    auth: headerAuth(),
    ownerSub: OWNER_A,
    log: () => {},
    characterStore: store as any,
    drive: over.noDrive ? null : (drive as any),
    ai: {
      kek: await importKek(randomBytes(32).toString("base64")),
      appKeys: appKeys as any,
      spend: spend as any,
      fetch: providerFetch as any,
    },
  });
  const s = http.createServer(app);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const port = (s.address() as AddressInfo).port;
  /** Raw request so Content-Length / Transfer-Encoding can be set without a Content-Type. */
  const raw = (method: string, path: string, headers: Record<string, string> = {}, body?: string) =>
    new Promise<{ status: number; headers: http.IncomingHttpHeaders; json: any }>(
      (resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              json: JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"),
            }),
          );
        });
        req.on("error", reject);
        if (body !== undefined) req.write(body);
        req.end();
      },
    );
  return { raw, store, appKeys, spend, drive, providerFetch, calls };
}

const asB = { "x-test-user": "b" };

describe("character routes", () => {
  it("non-owner: every method on /api/admin/characters and /api/admin/characters/:id/generate -> 403, zero fetch, store, spend and drive calls", async () => {
    const t = await spinUp();
    for (const path of ["/api/admin/characters", "/api/admin/characters/nu/generate"]) {
      for (const method of ["GET", "POST", "PUT", "DELETE"]) {
        const r = await t.raw(method, path, asB);
        expect(r.status, `${method} ${path}`).toBe(403);
      }
    }
    const jpeg = await t.raw(
      "POST",
      "/api/admin/characters/nu/generate",
      { ...asB, "content-type": "image/jpeg", "content-length": "4" },
      "\xff\xd8\xff\xe0",
    );
    expect(jpeg.status).toBe(403);
    expect(t.providerFetch).not.toHaveBeenCalled();
    for (const m of Object.values(t.store)) expect(m).not.toHaveBeenCalled();
    for (const m of [t.spend.reserve, t.spend.settle, t.appKeys.open])
      expect(m).not.toHaveBeenCalled();
    for (const m of [t.drive.createFile, t.drive.deleteFile]) expect(m).not.toHaveBeenCalled();
  });

  it("admin non-owner: GET admin characters 200 and generate passes the gate", async () => {
    const t = await spinUp();
    const h = { ...asB, "x-test-admin": "1" };
    expect((await t.raw("GET", "/api/admin/characters", h)).status).toBe(200);
    const gen = await t.raw("POST", "/api/admin/characters/nu/generate", h);
    expect(gen.status).not.toBe(403);
  });

  it("handler second layer with isAdmin true is not 403; false still 403", async () => {
    const run = async (isAdmin: boolean) => {
      const sent: { status?: number } = {};
      const res = {
        writeHead: (s: number) => {
          sent.status = s;
        },
        end: () => {},
      };
      await handleAdminCharacters({ method: "GET", headers: {} } as any, res as any, {
        parts: ["", "api", "admin", "characters"],
        userId: OWNER_B,
        ownerSub: OWNER_A,
        isAdmin,
        characters: null,
        characterSlots: { tryAcquire: () => null },
        ai: null,
        drive: null,
        id: "x",
        log: () => {},
      });
      return sent.status;
    };
    expect(await run(true)).not.toBe(403);
    expect(await run(false)).toBe(403);
  });

  it("handler second layer: a non-owner passed directly -> 403", async () => {
    const sent: { status?: number } = {};
    const res = {
      writeHead: (s: number) => {
        sent.status = s;
      },
      end: () => {},
    };
    await handleAdminCharacters({ method: "POST", headers: {} } as any, res as any, {
      parts: ["", "api", "admin", "characters", "nu", "generate"],
      userId: OWNER_B,
      ownerSub: OWNER_A,
      characters: null,
      characterSlots: { tryAcquire: () => null },
      ai: null,
      drive: null,
      id: "x",
      log: () => {},
    });
    expect(sent.status).toBe(403);
  });

  it("owner POST generate with any Content-Type -> 415; Content-Length > 0 or Transfer-Encoding without Content-Type -> 400; zero fetch and reserves", async () => {
    const t = await spinUp();
    const path = "/api/admin/characters/nu/generate";
    for (const ct of [
      "image/jpeg",
      "image/png",
      "multipart/form-data; boundary=x",
      "application/json",
    ]) {
      const r = await t.raw("POST", path, { "content-type": ct, "content-length": "2" }, "{}");
      expect(r.status, ct).toBe(415);
      expect(r.headers.connection).toBe("close");
    }
    const len = await t.raw("POST", path, { "content-length": "5" }, "hello");
    expect(len.status).toBe(400);
    expect(len.headers.connection).toBe("close");
    const chunked = await t.raw("POST", path, { "transfer-encoding": "chunked" }, "hello");
    expect(chunked.status).toBe(400);
    expect(t.providerFetch).not.toHaveBeenCalled();
    expect(t.spend.reserve).not.toHaveBeenCalled();
  });

  it("unknown id ('x', 'NU', '..', '%2e') -> 404 before any I/O", async () => {
    const t = await spinUp();
    for (const id of ["x", "NU", "..", "%2e"]) {
      const r = await t.raw("POST", `/api/admin/characters/${id}/generate`);
      expect(r.status, id).toBe(404);
    }
    expect(t.store.currentVersion).not.toHaveBeenCalled();
    expect(t.appKeys.open).not.toHaveBeenCalled();
    expect(t.providerFetch).not.toHaveBeenCalled();
  });

  it("key unset -> 409 not_configured, no spend reserve, no fetch", async () => {
    const t = await spinUp({
      appKeysOpen: async () => ({ ok: false, status: 409, code: "not_configured" }),
    });
    const r = await t.raw("POST", "/api/admin/characters/nu/generate");
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("not_configured");
    expect(t.spend.reserve).not.toHaveBeenCalled();
    expect(t.providerFetch).not.toHaveBeenCalled();
  });

  it("happy path order: key, reserve, one generations fetch with the fixed prompt, settle ok, Drive root file, commit(null) -> 200 version 1", async () => {
    const t = await spinUp();
    const r = await t.raw("POST", "/api/admin/characters/nu/generate");
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ id: "nu", version: 1, ready: true });
    expect(Object.keys(r.json).sort()).toEqual(["id", "ready", "updatedAt", "version"]);
    expect(t.calls).toEqual(["open", "reserve", "settle", "createFile"]);
    expect(t.spend.reserve).toHaveBeenCalledWith({
      provider: "openai",
      model: SHARED_IMAGE.model,
      kind: "character_ref",
    });
    expect(t.spend.settle).toHaveBeenCalledWith("spend-1", "ok");
    expect(t.providerFetch).toHaveBeenCalledTimes(1);
    const [url, init] = t.providerFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENAI_GENERATIONS_URL);
    expect(JSON.parse(String(init.body)).prompt).toBe(buildCharacterPrompt("nu"));
    const file = (t.drive.createFile.mock.calls as any)[0][0];
    expect(file.parentId).toBeUndefined();
    expect(file.name).toBe("character-nu-v1.webp");
    expect(file.appProperties).toEqual({ app: "tudo-character", characterId: "nu", version: "1" });
    expect(t.store.commit).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "nu",
        expectedVersion: null,
        driveFileId: "newFile0123456789",
        promptVersion: 1,
        model: SHARED_IMAGE.model,
        actorUserId: OWNER_A,
      }),
    );
    expect(t.drive.deleteFile).not.toHaveBeenCalled();
  });

  it("replace: commit with expectedVersion 1 -> 200 version 2; deleteFile never called", async () => {
    const t = await spinUp({
      rows: [{ id: "nu", version: 1, promptVersion: 1, updatedAt: "2026-12-12T00:00:00.000Z" }],
    });
    const r = await t.raw("POST", "/api/admin/characters/nu/generate");
    expect(r.status).toBe(200);
    expect(r.json.version).toBe(2);
    expect(t.store.commit).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 1 }));
    expect((t.drive.createFile.mock.calls as any)[0][0].name).toBe("character-nu-v2.webp");
    expect(t.drive.deleteFile).not.toHaveBeenCalled();
  });

  it("cap_reached -> 503 ai_cap_reached, no fetch; unpriced -> 503 server_misconfigured, no fetch", async () => {
    for (const [status, code] of [
      ["cap_reached", "ai_cap_reached"],
      ["unpriced", "server_misconfigured"],
    ]) {
      const t = await spinUp({ reserve: async () => ({ status }) });
      const r = await t.raw("POST", "/api/admin/characters/nu/generate");
      expect(r.status, code).toBe(503);
      expect(r.json.error.code).toBe(code);
      expect(t.providerFetch).not.toHaveBeenCalled();
    }
  });

  it("provider error -> settle(code), mapped status, no createFile, no commit", async () => {
    const t = await spinUp({ providerFetch: async () => new Response("{}", { status: 401 }) });
    const r = await t.raw("POST", "/api/admin/characters/nu/generate");
    expect(r.status).toBe(422);
    expect(r.json.error.code).toBe("invalid_key");
    expect(t.spend.settle).toHaveBeenCalledWith("spend-1", "invalid_key");
    expect(t.providerFetch).toHaveBeenCalledTimes(1);
    expect(t.drive.createFile).not.toHaveBeenCalled();
    expect(t.store.commit).not.toHaveBeenCalled();
  });

  it("Drive createFile fails after a paid call -> 503 photos_unavailable or 502 character_store_failed; spend stays charged; no commit", async () => {
    for (const [code, status, body] of [
      ["drive_auth", 503, "photos_unavailable"],
      ["drive_bad_response", 502, "character_store_failed"],
    ] as const) {
      const t = await spinUp({
        createFile: async () => {
          throw Object.assign(new Error(code), { code });
        },
      });
      const r = await t.raw("POST", "/api/admin/characters/nu/generate");
      expect(r.status, code).toBe(status);
      expect(r.json.error.code).toBe(body);
      expect(t.spend.settle).toHaveBeenCalledWith("spend-1", "ok");
      expect(t.store.commit).not.toHaveBeenCalled();
      expect(t.drive.deleteFile).not.toHaveBeenCalled();
    }
    const noDrive = await spinUp({ noDrive: true });
    const r = await noDrive.raw("POST", "/api/admin/characters/nu/generate");
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe("photos_unavailable");
    expect(noDrive.providerFetch).not.toHaveBeenCalled();
  });

  it("commit conflict -> 409 conflict; the new file deleted best-effort (deleteFile called only with the new id)", async () => {
    const t = await spinUp({ commit: async () => ({ ok: false, code: "conflict" }) });
    const r = await t.raw("POST", "/api/admin/characters/nu/generate");
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("conflict");
    expect(t.drive.deleteFile.mock.calls).toEqual([["newFile0123456789"]]);
  });

  it("second concurrent generate while one is in flight -> 503 ai_busy with Retry-After, one fetch total", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const t = await spinUp({
      providerFetch: async () => {
        await gate;
        return new Response(GOOD_BODY(), { status: 200 });
      },
    });
    const first = t.raw("POST", "/api/admin/characters/nu/generate");
    await vi.waitFor(() => expect(t.providerFetch).toHaveBeenCalledTimes(1));
    const second = await t.raw("POST", "/api/admin/characters/nam/generate");
    expect(second.status).toBe(503);
    expect(second.json.error.code).toBe("ai_busy");
    expect(second.headers["retry-after"]).toBe("5");
    release();
    expect((await first).status).toBe(200);
    expect(t.providerFetch).toHaveBeenCalledTimes(1);
  });

  it("GET /api/characters as a non-owner -> ids in order with version and ready, no driveFileId, model or prompt keys", async () => {
    const t = await spinUp({
      pgRows: [
        {
          id: "nu",
          version: 3,
          prompt_version: 1,
          model: "secret-model",
          drive_file_id: "secretDriveFile1",
          mime_type: "image/webp",
          updated_at: "2026-12-12T00:00:00Z",
        },
      ],
    });
    const r = await t.raw("GET", "/api/characters", asB);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({
      characters: [
        { id: "nu", version: 3, ready: true },
        { id: "nam", version: null, ready: false },
      ],
    });
    expect(JSON.stringify(r.json)).not.toMatch(/secret|driveFileId|model|prompt/);
  });

  it("GET /api/admin/characters as the owner -> promptVersion and generatedPromptVersion, no Drive id", async () => {
    const t = await spinUp({
      rows: [{ id: "nam", version: 2, promptVersion: 1, updatedAt: "2026-12-12T00:00:00.000Z" }],
    });
    const r = await t.raw("GET", "/api/admin/characters");
    expect(r.status).toBe(200);
    expect(r.json.characters).toEqual([
      {
        id: "nu",
        version: null,
        ready: false,
        promptVersion: 1,
        generatedPromptVersion: null,
        updatedAt: null,
      },
      {
        id: "nam",
        version: 2,
        ready: true,
        promptVersion: 1,
        generatedPromptVersion: 1,
        updatedAt: "2026-12-12T00:00:00.000Z",
      },
    ]);
    expect(JSON.stringify(r.json)).not.toMatch(/drive/i);
  });
});
