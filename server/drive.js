// @ts-check
// Google Drive v3 client for item photos (D27). Plain fetch, scope drive.file, no dependency.
// Secrets come from runtime env only. Errors carry a fixed code and nothing else: no message text from Google,
// no URL, no headers, no cause. Log entries hold {event, op, status, code, reason} only.
import { randomBytes } from "node:crypto";
import { isUuid } from "./validate.js";

export class DriveConfigError extends Error {}

/** @typedef {"drive_not_configured"|"drive_auth"|"drive_not_found"|"drive_forbidden"|"drive_rate_limited"|"drive_unavailable"|"drive_too_large"|"drive_bad_response"|"drive_folder_not_found"|"drive_invalid_id"} DriveCode */

export class DriveError extends Error {
  /** @param {DriveCode} code @param {number} [status] */
  constructor(code, status) {
    super(code);
    this.name = "DriveError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

const NAMES = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
  "DRIVE_FOLDER_ID",
];
const FOLDER_RE = /^[A-Za-z0-9_-]{10,200}$/;
const FILE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;
const MIME_RE = /^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/;
const FOLDER_MIME = "application/vnd.google-apps.folder";
const MAX_BYTES = 5 * 1024 * 1024;
const REASONS = new Set([
  "invalid_grant",
  "invalid_client",
  "unauthorized_client",
  "rateLimitExceeded",
  "userRateLimitExceeded",
  "storageQuotaExceeded",
  "insufficientFilePermissions",
  "notFound",
  "cannotAddParent",
  "authError",
  "backendError",
]);
const AUTH_REASONS = new Set(["invalid_grant", "invalid_client", "unauthorized_client"]);
const RATE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded"]);

/**
 * An empty string counts as unset. All four unset: off. All four set and valid: on. Anything else throws, naming
 * variables only, never values.
 * @param {Record<string, string | undefined>} env
 * @returns {{ mode: "off" } | { mode: "on", clientId: string, clientSecret: string, refreshToken: string, folderId: string }}
 */
export function loadDriveConfig(env) {
  const vals = NAMES.map((n) => env[n] || "");
  const missing = NAMES.filter((_, i) => !vals[i]);
  if (missing.length === NAMES.length) return { mode: "off" };
  if (missing.length > 0) {
    throw new DriveConfigError(`Google Drive config is incomplete, missing: ${missing.join(", ")}`);
  }
  const bad = NAMES.filter((_, i) => /\s/.test(vals[i]));
  const [clientId, clientSecret, refreshToken, folderId] = vals;
  if (!bad.includes(NAMES[0]) && !clientId.endsWith(".apps.googleusercontent.com")) {
    bad.push(NAMES[0]);
  }
  if (!bad.includes(NAMES[3]) && !FOLDER_RE.test(folderId)) bad.push(NAMES[3]);
  if (bad.length > 0)
    throw new DriveConfigError(`malformed Google Drive config: ${bad.join(", ")}`);
  return { mode: "on", clientId, clientSecret, refreshToken, folderId };
}

/** @param {string} folderId */
function checkRoot(folderId) {
  if (typeof folderId !== "string" || !FOLDER_RE.test(folderId)) {
    throw new DriveError("drive_invalid_id");
  }
}

/**
 * Files (never folders) directly in one folder, tagged app=tudo, not trashed. The sweep and the relocation script
 * list the root and each user subfolder with it.
 * @param {string} folderId
 */
export function taggedFilesQuery(folderId) {
  checkRoot(folderId);
  return `'${folderId}' in parents and trashed = false and mimeType != '${FOLDER_MIME}' and appProperties has { key='app' and value='tudo' }`;
}

/**
 * Files (never folders) directly in one folder, tagged app=tudo-render (F-711.5.2), not trashed. Distinct from
 * taggedFilesQuery: the photo sweep never sees render files and the render sweep never sees photos.
 * @param {string} folderId
 */
export function renderFilesQuery(folderId) {
  checkRoot(folderId);
  return `'${folderId}' in parents and trashed = false and mimeType != '${FOLDER_MIME}' and appProperties has { key='app' and value='tudo-render' }`;
}

/** The per-user subfolders of the root (T-021), tagged app=tudo-folder. @param {string} rootId */
export function subfoldersQuery(rootId) {
  checkRoot(rootId);
  return `'${rootId}' in parents and trashed = false and mimeType = '${FOLDER_MIME}' and appProperties has { key='app' and value='tudo-folder' }`;
}

/** The subfolder(s) of one user. @param {string} rootId @param {string} userId */
export function userFolderQuery(rootId, userId) {
  checkRoot(rootId);
  if (typeof userId !== "string" || !isUuid(userId)) throw new DriveError("drive_invalid_id");
  return `${subfoldersQuery(rootId)} and appProperties has { key='userId' and value='${userId}' }`;
}

/** @param {string} text @returns {string | undefined} an allowlisted reason */
function reasonOf(text) {
  /** @type {any} */
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return undefined;
  }
  const r = j?.error?.errors?.[0]?.reason ?? (typeof j?.error === "string" ? j.error : undefined);
  if (typeof r !== "string") return undefined;
  return REASONS.has(r) ? r : "other";
}

/**
 * @param {{
 *   config: { clientId: string, clientSecret: string, refreshToken: string, folderId: string },
 *   fetch?: typeof fetch, now?: () => number, sleep?: (ms: number) => Promise<void>, random?: () => number,
 *   log?: (entry: Record<string, unknown>) => void,
 *   tokenUrl?: string, apiBase?: string, uploadBase?: string,
 *   timeouts?: { token?: number, meta?: number, upload?: number, headers?: number },
 * }} opts
 */
export function createDriveClient({
  config,
  fetch: doFetch = globalThis.fetch,
  now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  random = Math.random,
  log = () => {},
  tokenUrl = "https://oauth2.googleapis.com/token",
  apiBase = "https://www.googleapis.com/drive/v3",
  uploadBase = "https://www.googleapis.com/upload/drive/v3",
  timeouts = {},
}) {
  const t = { token: 10_000, meta: 10_000, upload: 30_000, headers: 10_000, ...timeouts };
  const MAX_ATTEMPTS = 3;
  /** @type {{ token: string, expires: number } | null} */
  let cached = null;
  /** @type {Promise<string> | null} */
  let inflight = null;
  let cooldownUntil = 0;

  /** @param {string} op @param {number | undefined} status @param {string} code @param {string} [reason] */
  const note = (op, status, code, reason) => {
    /** @type {Record<string, unknown>} */
    const entry = { event: "drive", op, code };
    if (status !== undefined) entry.status = status;
    if (reason !== undefined) entry.reason = reason;
    log(entry);
  };

  /** @param {Response} res @param {number} attempt */
  const backoff = (res, attempt) => {
    const ra = Number(res.headers.get("retry-after"));
    if (res.headers.get("retry-after") && Number.isFinite(ra) && ra >= 0)
      return Math.min(ra, 10) * 1000;
    return 500 * 2 ** attempt + Math.floor(random() * 250);
  };

  /**
   * One fetch with a timeout. `streaming`: the timer covers only the headers; the caller's signal then owns the body.
   * @param {string} url @param {RequestInit} init @param {number} ms @param {AbortSignal | undefined} signal
   * @param {boolean} streaming
   * @param {"manual" | "follow"} redirect
   * @returns {Promise<{ res: Response, text: string }>}
   */
  async function once(url, init, ms, signal, streaming, redirect) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    const onAbort = () => ctl.abort();
    let handedOver = false;
    if (signal?.aborted) ctl.abort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const res = await doFetch(url, { ...init, redirect, signal: ctl.signal });
      if (streaming && res.ok) {
        clearTimeout(timer);
        handedOver = true;
        return { res, text: "" };
      }
      const text = await res.text();
      return { res, text };
    } finally {
      clearTimeout(timer);
      if (!handedOver) signal?.removeEventListener("abort", onAbort);
    }
  }

  async function refresh() {
    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: "refresh_token",
    }).toString();
    for (let attempt = 0; ; attempt++) {
      const last = attempt >= MAX_ATTEMPTS - 1;
      /** @type {{ res: Response, text: string }} */
      let r;
      try {
        r = await once(
          tokenUrl,
          {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body,
          },
          t.token,
          undefined,
          false,
          "manual",
        );
      } catch {
        note("token", undefined, "drive_unavailable");
        if (last) throw new DriveError("drive_unavailable");
        await sleep(500 * 2 ** attempt + Math.floor(random() * 250));
        continue;
      }
      const { res, text } = r;
      if (res.ok) {
        /** @type {any} */
        let j;
        try {
          j = JSON.parse(text);
        } catch {
          j = null;
        }
        if (!j || typeof j.access_token !== "string" || !j.access_token) {
          note("token", res.status, "drive_bad_response");
          throw new DriveError("drive_bad_response");
        }
        const secs = typeof j.expires_in === "number" ? j.expires_in : 3600;
        cached = { token: j.access_token, expires: now() + Math.max(0, secs - 60) * 1000 };
        return j.access_token;
      }
      if (res.status >= 300 && res.status < 400) {
        note("token", res.status, "drive_bad_response");
        throw new DriveError("drive_bad_response", res.status);
      }
      const reason = reasonOf(text);
      if (res.status === 429 || res.status >= 500) {
        note("token", res.status, "drive_unavailable", reason);
        if (last)
          throw new DriveError(
            res.status === 429 ? "drive_rate_limited" : "drive_unavailable",
            res.status,
          );
        await sleep(backoff(res, attempt));
        continue;
      }
      if (reason && AUTH_REASONS.has(reason)) cooldownUntil = now() + 60_000;
      note("token", res.status, "drive_auth", reason);
      throw new DriveError("drive_auth", res.status);
    }
  }

  /** @returns {Promise<string>} */
  function getToken() {
    if (now() < cooldownUntil) return Promise.reject(new DriveError("drive_auth"));
    if (cached && now() < cached.expires) return Promise.resolve(cached.token);
    if (!inflight) {
      inflight = refresh().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  /**
   * @param {string} op
   * @param {{ method: string, url: string, headers?: Record<string, string>, body?: Uint8Array, timeoutMs: number,
   *   retry: boolean, signal?: AbortSignal, streaming?: boolean, follow?: boolean }} o
   */
  async function request(op, o) {
    let authRetried = false;
    for (let attempt = 0; ; attempt++) {
      const token = await getToken();
      const last = !o.retry || attempt >= MAX_ATTEMPTS - 1;
      /** @type {{ res: Response, text: string }} */
      let r;
      try {
        r = await once(
          o.url,
          {
            method: o.method,
            headers: { ...o.headers, authorization: `Bearer ${token}` },
            body: o.body,
          },
          o.timeoutMs,
          o.signal,
          o.streaming === true,
          o.follow === true ? "follow" : "manual",
        );
      } catch {
        note(op, undefined, "drive_unavailable");
        if (o.signal?.aborted || last) throw new DriveError("drive_unavailable");
        await sleep(500 * 2 ** attempt + Math.floor(random() * 250));
        continue;
      }
      const { res, text } = r;
      if (res.ok) return r;
      const reason = reasonOf(text);
      const status = res.status;
      if (status === 401) {
        note(op, status, "drive_auth", reason);
        if (authRetried) throw new DriveError("drive_auth", status);
        authRetried = true;
        cached = null;
        attempt--;
        continue;
      }
      const rate =
        status === 429 || (status === 403 && reason !== undefined && RATE_REASONS.has(reason));
      const server = status >= 500;
      if (rate || (server && o.retry)) {
        const code = rate ? "drive_rate_limited" : "drive_unavailable";
        note(op, status, code, reason);
        if (last) throw new DriveError(code, status);
        await sleep(backoff(res, attempt));
        continue;
      }
      /** @type {DriveCode} */
      const code =
        status === 404
          ? "drive_not_found"
          : status === 403
            ? "drive_forbidden"
            : server
              ? "drive_unavailable"
              : "drive_bad_response";
      note(op, status, code, reason);
      throw new DriveError(code, status);
    }
  }

  /** @param {string} id */
  const fileUrl = (id) => {
    if (typeof id !== "string" || !FILE_ID_RE.test(id)) throw new DriveError("drive_invalid_id");
    return `${apiBase}/files/${encodeURIComponent(id)}`;
  };

  return {
    /** Read-only: the configured root folder id (not a secret, never logged). */
    rootFolderId: config.folderId,

    /**
     * Never retried on 5xx, network errors or timeouts (not idempotent); a 401 is refreshed and retried once.
     * `parentId` (a folder id) defaults to the configured root.
     * @param {{ name: string, mimeType: string, bytes: Uint8Array, appProperties?: Record<string, string>, parentId?: string }} f
     * @returns {Promise<{ id: string, size: number, mimeType: string }>}
     */
    async createFile({ name, mimeType, bytes, appProperties, parentId }) {
      if (parentId !== undefined && (typeof parentId !== "string" || !FOLDER_RE.test(parentId))) {
        throw new DriveError("drive_invalid_id");
      }
      if (bytes.byteLength > MAX_BYTES) throw new DriveError("drive_too_large");
      if (!MIME_RE.test(mimeType)) throw new DriveError("drive_bad_response");
      const boundary = `tudo${randomBytes(12).toString("hex")}`;
      const meta = JSON.stringify({
        name,
        mimeType,
        parents: [parentId ?? config.folderId],
        appProperties,
      });
      const body = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
            `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        ),
        bytes,
        Buffer.from(`\r\n--${boundary}--`),
      ]);
      const { text } = await request("create", {
        method: "POST",
        url: `${uploadBase}/files?uploadType=multipart&fields=id,size,mimeType`,
        headers: { "content-type": `multipart/related; boundary=${boundary}` },
        body,
        timeoutMs: t.upload,
        retry: false,
      });
      /** @type {any} */
      let j;
      try {
        j = JSON.parse(text);
      } catch {
        j = null;
      }
      if (!j || typeof j.id !== "string" || !FILE_ID_RE.test(j.id)) {
        note("create", 200, "drive_bad_response");
        throw new DriveError("drive_bad_response");
      }
      return { id: j.id, size: Number(j.size), mimeType: String(j.mimeType ?? mimeType) };
    },

    /**
     * A folder inside the root. Not retried (not idempotent); a 401 is refreshed and retried once.
     * @param {{ name: string, appProperties?: Record<string, string> }} f @returns {Promise<{ id: string }>}
     */
    async createFolder({ name, appProperties }) {
      const { text } = await request("folder-create", {
        method: "POST",
        url: `${apiBase}/files?fields=id`,
        headers: { "content-type": "application/json" },
        body: Buffer.from(
          JSON.stringify({
            name,
            mimeType: FOLDER_MIME,
            parents: [config.folderId],
            appProperties,
          }),
        ),
        timeoutMs: t.meta,
        retry: false,
      });
      /** @type {any} */
      let j;
      try {
        j = JSON.parse(text);
      } catch {
        j = null;
      }
      if (!j || typeof j.id !== "string" || !FILE_ID_RE.test(j.id)) {
        note("folder-create", 200, "drive_bad_response");
        throw new DriveError("drive_bad_response");
      }
      return { id: j.id };
    },

    /**
     * Moves a file between folders in one PATCH and merges `appProperties`. Idempotent, so retried.
     * @param {string} id @param {{ addParent: string, removeParent: string, appProperties?: Record<string, string> }} o
     */
    async moveFile(id, { addParent, removeParent, appProperties }) {
      for (const p of [addParent, removeParent]) {
        if (typeof p !== "string" || !FOLDER_RE.test(p)) throw new DriveError("drive_invalid_id");
      }
      const params = new URLSearchParams({
        addParents: addParent,
        removeParents: removeParent,
        fields: "id,parents",
      });
      await request("move", {
        method: "PATCH",
        url: `${fileUrl(id)}?${params}`,
        headers: { "content-type": "application/json" },
        body: Buffer.from(JSON.stringify({ appProperties: appProperties ?? {} })),
        timeoutMs: t.meta,
        retry: true,
      });
    },

    /** @param {string} id @returns {Promise<string[]>} the file's parent folder ids */
    async getParents(id) {
      const { text } = await request("parents", {
        method: "GET",
        url: `${fileUrl(id)}?fields=id,parents`,
        timeoutMs: t.meta,
        retry: true,
      });
      /** @type {any} */
      let j;
      try {
        j = JSON.parse(text);
      } catch {
        j = null;
      }
      const ok =
        j &&
        Array.isArray(j.parents) &&
        j.parents.every((/** @type {any} */ p) => typeof p === "string" && FILE_ID_RE.test(p));
      if (!ok) {
        note("parents", 200, "drive_bad_response");
        throw new DriveError("drive_bad_response");
      }
      return j.parents;
    },

    /**
     * The body is a web stream owned by the caller; `signal` aborts it. Every caller passes a per-request signal
     * with a deadline: a handed-over stream keeps its abort listener until that signal goes away.
     * @param {string} id @param {{ signal?: AbortSignal }} [opts]
     * @returns {Promise<{ body: ReadableStream<Uint8Array>, contentType: string | null, contentLength: number | null }>}
     */
    async getMedia(id, { signal } = {}) {
      const { res } = await request("get", {
        method: "GET",
        url: `${fileUrl(id)}?alt=media`,
        headers: { "accept-encoding": "identity" },
        timeoutMs: t.headers,
        retry: true,
        signal,
        streaming: true,
        follow: true,
      });
      if (!res.body) throw new DriveError("drive_bad_response");
      const len = res.headers.get("content-length");
      return {
        body: res.body,
        contentType: res.headers.get("content-type"),
        contentLength: len !== null && /^\d+$/.test(len) ? Number(len) : null,
      };
    },

    /** Permanent delete; an already-gone file counts as success. @param {string} id */
    async deleteFile(id) {
      try {
        await request("delete", {
          method: "DELETE",
          url: fileUrl(id),
          timeoutMs: t.meta,
          retry: true,
        });
      } catch (err) {
        if (err instanceof DriveError && err.code === "drive_not_found") return;
        throw err;
      }
    },

    /**
     * One page of files. `createdTime` is epoch ms or null; a malformed answer is drive_bad_response.
     * @param {{ q: string, pageToken?: string }} o
     * @returns {Promise<{ files: { id: string, createdTime: number | null, appProperties: Record<string, string> }[], nextPageToken: string | undefined }>}
     */
    async listFiles({ q, pageToken }) {
      const params = new URLSearchParams({
        q,
        fields: "nextPageToken,files(id,createdTime,appProperties)",
        pageSize: "1000",
        spaces: "drive",
      });
      if (pageToken !== undefined) params.set("pageToken", pageToken);
      const { text } = await request("list", {
        method: "GET",
        url: `${apiBase}/files?${params}`,
        timeoutMs: t.meta,
        retry: true,
      });
      /** @type {any} */
      let j;
      try {
        j = JSON.parse(text);
      } catch {
        j = null;
      }
      const next = j?.nextPageToken;
      if (
        !j ||
        !Array.isArray(j.files) ||
        (next !== undefined && (typeof next !== "string" || !next || next.length > 4096)) ||
        j.files.some((/** @type {any} */ f) => typeof f?.id !== "string" || !FILE_ID_RE.test(f.id))
      ) {
        note("list", 200, "drive_bad_response");
        throw new DriveError("drive_bad_response");
      }
      return {
        files: j.files.map((/** @type {any} */ f) => {
          const ms = typeof f.createdTime === "string" ? Date.parse(f.createdTime) : NaN;
          const props = f.appProperties;
          const plain =
            props !== null &&
            typeof props === "object" &&
            !Array.isArray(props) &&
            Object.values(props).every((v) => typeof v === "string");
          return {
            id: f.id,
            createdTime: Number.isFinite(ms) ? ms : null,
            appProperties: plain ? props : {},
          };
        }),
        nextPageToken: next,
      };
    },

    /** The configured folder must exist, be a folder and not be trashed. */
    async checkFolder() {
      try {
        const { text } = await request("folder", {
          method: "GET",
          url: `${fileUrl(config.folderId)}?fields=id,mimeType,trashed`,
          timeoutMs: t.meta,
          retry: true,
        });
        /** @type {any} */
        let j;
        try {
          j = JSON.parse(text);
        } catch {
          throw new DriveError("drive_bad_response");
        }
        if (j?.mimeType !== "application/vnd.google-apps.folder" || j?.trashed === true) {
          throw new DriveError("drive_folder_not_found");
        }
      } catch (err) {
        if (err instanceof DriveError && err.code === "drive_not_found")
          throw new DriveError("drive_folder_not_found");
        throw err;
      }
    },
  };
}
