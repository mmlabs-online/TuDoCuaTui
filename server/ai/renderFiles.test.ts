// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { taggedFilesQuery } from "../drive.js";
import {
  checkRenderBytes,
  deleteRenderFiles,
  readRenderFile,
  RENDER_MAX_BYTES,
  RENDER_TAG,
  RenderFileError,
  storeRenderFile,
} from "./renderFiles.js";

const USER = "0190a6f2-7c3e-7b8a-9d4e-000000000001";
const RID = "0190a6f2-7c3e-7b8a-9d4e-0000000000aa";
const webp = (n = 64) => {
  const b = new Uint8Array(n);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x45, 0x42, 0x50], 8);
  return b;
};
const jpeg = (n = 64) => {
  const b = new Uint8Array(n);
  b.set([0xff, 0xd8, 0xff], 0);
  return b;
};
const setup = (createFile = vi.fn(async () => ({ id: "driveFileId12345" }))) => {
  const drive = { createFile, getMedia: vi.fn(async () => "media"), deleteFile: vi.fn() };
  const folders = { resolve: vi.fn(async () => "folderXYZ"), forget: vi.fn() };
  return { drive, folders };
};
const store = (s: ReturnType<typeof setup>, over: Record<string, unknown> = {}) =>
  storeRenderFile({
    drive: s.drive as any,
    folders: s.folders,
    userId: USER,
    renderId: RID,
    bytes: webp(),
    mimeType: "image/webp",
    ...over,
  });
const code = (p: Promise<unknown> | (() => unknown)) =>
  (typeof p === "function" ? Promise.resolve().then(p) : p).then(
    () => null,
    (e: RenderFileError) => e.code,
  );

describe("render files", () => {
  it("RENDER_TAG is 'tudo-render', differs from 'tudo', and taggedFilesQuery(root) does not match it", () => {
    expect(RENDER_TAG).toBe("tudo-render");
    const q = taggedFilesQuery("rootFolder12345");
    expect(q).toContain("value='tudo' }");
    expect(q).not.toContain("tudo-render");
  });

  it("writes to the user's folder with appProperties { app: 'tudo-render', renderId, userId }, name .webp / .jpg", async () => {
    const s = setup();
    await store(s);
    expect(s.folders.resolve).toHaveBeenCalledWith(USER);
    expect(s.drive.createFile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: `${RID}.webp`,
        mimeType: "image/webp",
        parentId: "folderXYZ",
        appProperties: { app: "tudo-render", renderId: RID, userId: USER },
      }),
    );
    await store(s, { bytes: jpeg(), mimeType: "image/jpeg" });
    expect(s.drive.createFile).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: `${RID}.jpg` }),
    );
  });

  it("returns { driveFileId, bytes, mimeType } from createFile", async () => {
    expect(await store(setup(), { bytes: webp(100) })).toEqual({
      driveFileId: "driveFileId12345",
      bytes: 100,
      mimeType: "image/webp",
    });
  });

  it("RENDER_MAX_BYTES + 1 -> render_too_large; folders.resolve and createFile never called", async () => {
    const s = setup();
    expect(await code(store(s, { bytes: webp(RENDER_MAX_BYTES + 1) }))).toBe("render_too_large");
    expect(s.folders.resolve).not.toHaveBeenCalled();
    expect(s.drive.createFile).not.toHaveBeenCalled();
  });

  it("exactly RENDER_MAX_BYTES (valid WebP header) is stored", async () => {
    const s = setup();
    expect((await store(s, { bytes: webp(RENDER_MAX_BYTES) })).bytes).toBe(RENDER_MAX_BYTES);
    expect(s.drive.createFile).toHaveBeenCalledTimes(1);
  });

  it("empty bytes -> render_bad_type; createFile never called", async () => {
    const s = setup();
    expect(await code(store(s, { bytes: new Uint8Array(0) }))).toBe("render_bad_type");
    expect(s.drive.createFile).not.toHaveBeenCalled();
  });

  it("claimed image/webp with JPEG magic (and the reverse) -> render_bad_type", () => {
    expect(() => checkRenderBytes(jpeg(), "image/webp")).toThrow(/render_bad_type/);
    expect(() => checkRenderBytes(webp(), "image/jpeg")).toThrow(/render_bad_type/);
    expect(() => checkRenderBytes(webp().subarray(0, 8), "image/webp")).toThrow(/render_bad_type/);
  });

  it("image/png or any other mime -> render_bad_type", () => {
    for (const m of ["image/png", "", "text/plain"]) {
      expect(() => checkRenderBytes(webp(), m)).toThrow(/render_bad_type/);
    }
  });

  it("non-uuid userId or renderId -> render_bad_input before any Drive call", async () => {
    const s = setup();
    expect(await code(store(s, { userId: "nope" }))).toBe("render_bad_input");
    expect(await code(store(s, { renderId: "../x" }))).toBe("render_bad_input");
    expect(s.folders.resolve).not.toHaveBeenCalled();
    expect(s.drive.createFile).not.toHaveBeenCalled();
  });

  it("drive_not_found from createFile calls folders.forget(userId) and rethrows", async () => {
    const err = Object.assign(new Error("x"), { code: "drive_not_found" });
    const s = setup(vi.fn(async () => Promise.reject(err)));
    await expect(store(s)).rejects.toBe(err);
    expect(s.folders.forget).toHaveBeenCalledWith(USER);
  });

  it("readRenderFile passes the id and signal to drive.getMedia", async () => {
    const s = setup();
    const signal = new AbortController().signal;
    await readRenderFile(s.drive as any, "driveFileId12345", { signal });
    expect(s.drive.getMedia).toHaveBeenCalledWith("driveFileId12345", { signal });
  });

  it("deleteRenderFiles: a failing delete logs { event: 'render_orphan', renderId, code } and continues; never logs the Drive id", async () => {
    const s = setup();
    s.drive.deleteFile
      .mockRejectedValueOnce(Object.assign(new Error("x"), { code: "drive_unavailable" }))
      .mockResolvedValueOnce(undefined);
    const log = vi.fn();
    await deleteRenderFiles(
      s.drive as any,
      [
        { id: "r1", drive_file_id: "secretDriveId111" },
        { id: "r2", drive_file_id: "secretDriveId222" },
        { id: "r3", drive_file_id: null },
      ],
      log,
    );
    expect(s.drive.deleteFile).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith({
      event: "render_orphan",
      renderId: "r1",
      code: "drive_unavailable",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secretDriveId");
  });
});
