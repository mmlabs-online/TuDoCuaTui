// @ts-check
// Drive files for try-on renders (F-711.1, D59(4)). Renders live in the user's own folder under the tag
// app=tudo-render, which the photo sweep and the item_photos quota never match (drive.js taggedFilesQuery is
// exact on app=tudo). Stored as sent by the provider: only a size cap and a magic-byte check, no decode or
// re-encode (D48). Logs never carry Drive ids.
import { isUuid } from "../validate.js";

export const RENDER_TAG = "tudo-render";
/** Enforced stored size. The DB check (1 MiB) is only a backstop, so this can be tuned without a migration. */
export const RENDER_MAX_BYTES = 400 * 1024;
export const RENDER_MIME_TYPES = Object.freeze(["image/webp", "image/jpeg"]);

export class RenderFileError extends Error {
  /** @param {string} code */
  constructor(code) {
    super(code);
    this.name = "RenderFileError";
    this.code = code;
  }
}

/** @param {Uint8Array} b @param {number} at @param {string} s */
const asciiAt = (b, at, s) => [...s].every((ch, i) => b[at + i] === ch.charCodeAt(0));

/**
 * @param {Uint8Array} bytes @param {string} mimeType
 * @returns {"webp" | "jpg"}
 */
export function checkRenderBytes(bytes, mimeType) {
  if (
    !RENDER_MIME_TYPES.includes(mimeType) ||
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength === 0
  ) {
    throw new RenderFileError("render_bad_type");
  }
  if (bytes.byteLength > RENDER_MAX_BYTES) throw new RenderFileError("render_too_large");
  if (mimeType === "image/jpeg") {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  } else if (bytes.byteLength >= 12 && asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP")) {
    return "webp";
  }
  throw new RenderFileError("render_bad_type");
}

/**
 * @param {{
 *   drive: ReturnType<typeof import("../drive.js").createDriveClient>,
 *   folders: { resolve(userId: string): Promise<string>, forget(userId: string): void },
 *   userId: string, renderId: string, bytes: Uint8Array, mimeType: string,
 * }} p
 * @returns {Promise<{ driveFileId: string, bytes: number, mimeType: string }>}
 */
export async function storeRenderFile({ drive, folders, userId, renderId, bytes, mimeType }) {
  if (!isUuid(userId) || !isUuid(renderId)) throw new RenderFileError("render_bad_input");
  const ext = checkRenderBytes(bytes, mimeType);
  let folderId;
  try {
    // The user's own folder; no fallback to the root (same as photos.js).
    folderId = await folders.resolve(userId);
    const file = await drive.createFile({
      name: `${renderId}.${ext}`,
      mimeType,
      bytes: /** @type {any} */ (bytes),
      parentId: folderId,
      appProperties: { app: RENDER_TAG, renderId, userId },
    });
    return { driveFileId: file.id, bytes: bytes.byteLength, mimeType };
  } catch (err) {
    if (/** @type {{ code?: string }} */ (err)?.code === "drive_not_found" && folderId) {
      folders.forget(userId);
    }
    throw err;
  }
}

/**
 * @param {ReturnType<typeof import("../drive.js").createDriveClient>} drive @param {string} driveFileId
 * @param {{ signal?: AbortSignal }} [opts]
 */
export const readRenderFile = (drive, driveFileId, { signal } = {}) =>
  drive.getMedia(driveFileId, { signal });

/**
 * Best-effort: a failed Drive delete leaves a tagged file behind. Logs the render id and the code only.
 * @param {ReturnType<typeof import("../drive.js").createDriveClient> | null} drive
 * @param {{ id: string, drive_file_id: string | null }[]} renders
 * @param {(entry: Record<string, unknown>) => void} log
 */
export async function deleteRenderFiles(drive, renders, log) {
  for (const r of renders) {
    if (!r.drive_file_id) continue;
    try {
      if (!drive) throw new RenderFileError("drive_not_configured");
      await drive.deleteFile(r.drive_file_id);
    } catch (err) {
      log({ event: "render_orphan", renderId: r.id, code: /** @type {any} */ (err)?.code });
    }
  }
}
