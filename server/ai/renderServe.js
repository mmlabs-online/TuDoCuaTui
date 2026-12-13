// @ts-check
// GET /api/renders/:id (F-711.5): streams a ready render to its owner. Copied from servePhoto (server/photos.js) on
// purpose (A6). The Drive id comes only from the RLS row; the type only from the row's mime_type through a fixed
// table, never from Drive. Errors and logs carry no render id or Drive id.
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { dbLogFields, mapDbError } from "../errors.js";
import { sendError } from "../http.js";
import { getReadyRenderFile } from "./renders.js";

const CONTENT_TYPES = /** @type {Record<string, string>} */ ({
  "image/webp": "image/webp",
  "image/jpeg": "image/jpeg",
});

/** @param {unknown} mime @returns {string | null} */
export function renderContentType(mime) {
  return typeof mime === "string" && Object.hasOwn(CONTENT_TYPES, mime)
    ? CONTENT_TYPES[mime]
    : null;
}

const RENDER_HEADERS = {
  // no-cache: every use revalidates, so a 304 is only reached through the owner check (D34).
  "Cache-Control": "private, no-cache",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Content-Disposition": "inline",
  "Cross-Origin-Resource-Policy": "same-origin",
};

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   pool: import("../items.js").Pool | null,
 *   userId: import("../user.js").UserId,
 *   drive: ReturnType<typeof import("../drive.js").createDriveClient> | null,
 *   renderId: string, id: string, log: (entry: Record<string, unknown>) => void, deadlineMs?: number,
 * }} ctx
 */
export async function serveRender(
  req,
  res,
  { pool, userId, drive, renderId, id, log, deadlineMs = 30_000 },
) {
  if (!drive) return sendError(res, 503, "photos_unavailable");
  if (!pool) return sendError(res, 503, "db_unavailable");
  /** @type {{ drive_file_id: string, mime_type: string } | null} */
  let row;
  try {
    row = await getReadyRenderFile(pool, userId, renderId);
  } catch (err) {
    const mapped = mapDbError(err);
    log({ event: "db_error", id, ...dbLogFields(err) });
    const extra = mapped.code === "internal" ? { requestId: id } : {};
    return sendError(res, mapped.status, mapped.code, extra);
  }
  if (!row?.drive_file_id) return sendError(res, 404, "not_found");

  const etag = `"${renderId}"`;
  const inm = String(req.headers["if-none-match"] ?? "");
  if (inm.trim() === "*" || inm.split(",").some((t) => t.trim() === etag)) {
    res.writeHead(304, { ...RENDER_HEADERS, ETag: etag });
    return res.end();
  }
  const type = renderContentType(row.mime_type);
  if (!type) {
    log({ event: "render_read_failed", code: "bad_mime" });
    return sendError(res, 502, "photo_fetch_failed");
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deadlineMs);
  res.once("close", () => {
    clearTimeout(timer);
    ctl.abort();
  });
  /** @type {Awaited<ReturnType<NonNullable<typeof drive>["getMedia"]>>} */
  let media;
  try {
    media = await drive.getMedia(row.drive_file_id, { signal: ctl.signal });
  } catch (err) {
    clearTimeout(timer);
    const code = /** @type {import("../drive.js").DriveError} */ (err)?.code;
    log({ event: "render_read_failed", code });
    if (res.headersSent || res.destroyed) return;
    if (code === "drive_not_found") return sendError(res, 404, "not_found");
    const config = ["drive_auth", "drive_forbidden", "drive_folder_not_found"];
    return config.includes(code)
      ? sendError(res, 503, "photos_unavailable")
      : sendError(res, 502, "photo_fetch_failed");
  }
  res.writeHead(200, {
    ...RENDER_HEADERS,
    "Content-Type": type,
    ETag: etag,
    ...(media.contentLength !== null && { "Content-Length": media.contentLength }),
  });
  try {
    await pipeline(Readable.fromWeb(/** @type {any} */ (media.body)), res, { signal: ctl.signal });
  } catch {
    log({ event: "render_read_failed", code: "stream" });
  } finally {
    clearTimeout(timer);
  }
}
