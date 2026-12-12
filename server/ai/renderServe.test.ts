// @vitest-environment node
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { OWNER_A } from "../test/auth.js";
import { fakePool } from "../test/fake-pool.js";
import { renderContentType, serveRender } from "./renderServe.js";

const RENDER = "11111111-1111-4111-8111-111111111111";
const DRIVE_ID = "fakefile00000001";

/** A ServerResponse stand-in: a writable that records the head and can be closed like a socket. */
function fakeRes() {
  const res = new PassThrough() as PassThrough & Record<string, any>;
  res.headersSent = false;
  const head = (status: number, headers: Record<string, unknown> = {}) => {
    res.headersSent = true;
    res.status = status;
    res.headers = headers;
    return res;
  };
  res.writeHead = head;
  res.resume();
  return res;
}

function setup(body: ReadableStream<Uint8Array>, mime = "image/webp") {
  const seen: { signal?: AbortSignal; calls: number } = { calls: 0 };
  const logs: Record<string, unknown>[] = [];
  const drive = {
    getMedia: async (_id: string, o: { signal?: AbortSignal }) => {
      seen.calls++;
      seen.signal = o.signal;
      return { body, contentType: "text/html", contentLength: null };
    },
  };
  const pool = fakePool({
    query: async () => ({ rows: [{ drive_file_id: DRIVE_ID, mime_type: mime }], rowCount: 1 }),
  });
  const run = (res: unknown, deadlineMs?: number) =>
    serveRender({ headers: {} } as never, res as never, {
      pool: pool as never,
      userId: OWNER_A,
      drive: drive as never,
      renderId: RENDER,
      id: "req",
      log: (e) => logs.push(e),
      deadlineMs,
    });
  return { seen, logs, run };
}

const neverEnding = () =>
  new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(new Uint8Array([1, 2])) });

describe("renderContentType", () => {
  it("maps only image/webp and image/jpeg; text/html, image/png, '' and undefined -> null", () => {
    expect(renderContentType("image/webp")).toBe("image/webp");
    expect(renderContentType("image/jpeg")).toBe("image/jpeg");
    for (const v of ["text/html", "image/png", "", undefined, "toString", "__proto__"]) {
      expect(renderContentType(v)).toBeNull();
    }
  });
});

describe("serveRender", () => {
  it("unknown mime_type in the row -> 502 photo_fetch_failed, no Drive call, body never contains the value", async () => {
    const { seen, run } = setup(neverEnding(), "text/html");
    const res = fakeRes();
    const chunks: Buffer[] = [];
    res.on("data", (c: Buffer) => chunks.push(c));
    await run(res);
    const body = Buffer.concat(chunks).toString();
    expect(res.status).toBe(502);
    expect(body).toContain("photo_fetch_failed");
    expect(body).not.toContain("text/html");
    expect(seen.calls).toBe(0);
  });

  it("aborts the getMedia signal after the deadline", async () => {
    const { seen, logs, run } = setup(neverEnding());
    const res = fakeRes();
    const closed = new Promise((r) => res.once("close", r));
    const done = run(res, 50);
    await new Promise((r) => setTimeout(r, 30));
    expect(seen.signal?.aborted).toBe(false);
    await done.catch(() => {});
    await closed;
    expect(seen.signal?.aborted).toBe(true);
    expect(res.status).toBe(200);
    expect(res.headers["Content-Type"]).toBe("image/webp");
    expect(JSON.stringify(logs)).not.toContain(RENDER);
    expect(JSON.stringify(logs)).not.toContain(DRIVE_ID);
  });

  it("aborts the getMedia signal when the client disconnects mid-stream", async () => {
    const { seen, run } = setup(neverEnding());
    const res = fakeRes();
    const done = run(res, 60_000);
    await new Promise((r) => setTimeout(r, 20));
    expect(seen.signal?.aborted).toBe(false);
    res.destroy();
    await done.catch(() => {});
    expect(seen.signal?.aborted).toBe(true);
  });

  it("logs carry no render id or Drive id (stream error after headers)", async () => {
    const body = new ReadableStream<Uint8Array>({
      start: (c) => {
        c.enqueue(new Uint8Array([1]));
        setTimeout(() => c.error(new Error(`boom ${DRIVE_ID} ${RENDER}`)), 10);
      },
    });
    const { logs, run } = setup(body);
    const res = fakeRes();
    await run(res, 60_000);
    expect(logs).toEqual([{ event: "render_read_failed", code: "stream" }]);
  });
});
