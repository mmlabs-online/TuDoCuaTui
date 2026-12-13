// @ts-check
// Character references (F-711.3, D59(9)).
//   GET  /api/characters                       - which characters exist (any signed-in user; no Drive id)
//   GET  /api/admin/characters                 - owner: the same plus prompt versions and timestamps
//   POST /api/admin/characters/:id/generate    - owner: create or replace one character from its fixed text
// The generate call takes no body: the prompt comes from characters.js and nothing the client sends reaches the
// provider, so no user photo can become a character. The owner pays through the shared key and the spend meter
// (D53); no user credits are involved. A replace keeps the previous Drive file and every existing render (OQ-22).
import { AI_ERROR_STATUS } from "./catalog.js";
import { withUser } from "../db.js";
import { sendError, sendJson } from "../http.js";
import { canAdmin } from "../me.js";
import { rejectUnread } from "../photos.js";
import { buildCharacterPrompt, CHARACTERS, isCharacterId, promptVersionOf } from "./characters.js";
import { listCharacterRows, storeCharacterFile } from "./characterStore.js";
import { openAiGenerateCall } from "./openai.js";
import { SHARED_IMAGE } from "./shared.js";

const DRIVE_CONFIG_CODES = [
  "drive_auth",
  "drive_forbidden",
  "drive_not_found",
  "drive_folder_not_found",
];

/**
 * GET /api/characters: ready flag and version per character, in CHARACTERS order.
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   pool: import("../items.js").Pool | null, userId: string, id: string,
 *   log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleCharacters(req, res, { pool, userId, id, log }) {
  if (!pool) return sendError(res, 503, "db_unavailable");
  try {
    const rows = await withUser(pool, /** @type {any} */ (userId), listCharacterRows, {
      readOnly: true,
    });
    const characters = CHARACTERS.map((c) => {
      const row = rows.find((r) => r.id === c.id);
      return { id: c.id, version: row ? row.version : null, ready: !!row };
    });
    return sendJson(res, 200, { characters });
  } catch {
    log({ event: "characters", id, action: "list", code: "db_unavailable" });
    return sendError(res, 503, "db_unavailable");
  }
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   parts: string[], userId: string, ownerSub: string | null, isAdmin?: boolean,
 *   characters: ReturnType<typeof import("./characterStore.js").createCharacterStore> | null,
 *   characterSlots: { tryAcquire(userId: string): (() => void) | null },
 *   ai: import("./routes.js").AiContext | null,
 *   drive: ReturnType<typeof import("../drive.js").createDriveClient> | null,
 *   id: string, log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleAdminCharacters(
  req,
  res,
  { parts, userId, ownerSub, isAdmin, characters, characterSlots, ai, drive, id, log },
) {
  if (!canAdmin(userId, ownerSub, isAdmin)) {
    log({ event: "admin_characters", id, action: "auth", code: "forbidden" });
    return sendError(res, 403, "forbidden");
  }
  const method = req.method ?? "";

  if (parts.length === 4 && method === "GET") {
    if (!characters) return sendError(res, 503, "db_unavailable");
    try {
      const rows = await characters.list();
      return sendJson(res, 200, {
        characters: CHARACTERS.map((c) => {
          const row = rows.find((r) => r.id === c.id);
          return {
            id: c.id,
            version: row ? row.version : null,
            ready: !!row,
            promptVersion: c.promptVersion,
            generatedPromptVersion: row ? row.promptVersion : null,
            updatedAt: row ? row.updatedAt : null,
          };
        }),
      });
    } catch {
      log({ event: "admin_characters", id, action: "list", code: "db_unavailable" });
      return sendError(res, 503, "db_unavailable");
    }
  }

  if (!(parts.length === 6 && parts[5] === "generate" && method === "POST")) {
    return sendError(res, 404, "not_found");
  }

  // No body is accepted: it is never read, so an upload cannot reach the provider.
  const contentType = req.headers["content-type"];
  if (contentType !== undefined) {
    return rejectUnread(req, res, 415, "unsupported_media_type");
  }
  const length = req.headers["content-length"];
  if ((length !== undefined && length !== "0") || req.headers["transfer-encoding"] !== undefined) {
    return rejectUnread(req, res, 400, "bad_request");
  }

  const characterId = parts[4];
  if (!isCharacterId(characterId)) return sendError(res, 404, "not_found");
  /** @param {string} code @param {Record<string, unknown>} [extra] */
  const note = (code, extra = {}) =>
    log({
      event: "admin_characters",
      id,
      action: "generate",
      character: characterId,
      code,
      ...extra,
    });

  const appKeys = ai?.appKeys;
  const spend = ai?.spend;
  if (!characters || !appKeys || !spend) {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
  if (!drive) {
    note("photos_unavailable");
    return sendError(res, 503, "photos_unavailable");
  }
  const release = characterSlots.tryAcquire(userId);
  if (!release) {
    note("ai_busy");
    return sendError(res, 503, "ai_busy", {}, { "Retry-After": "5" });
  }

  /** @type {string | null} */
  let newFileId = null;
  try {
    const expected = await characters.currentVersion(characterId);
    const k = await appKeys.open(SHARED_IMAGE.provider);
    if (!k.ok) {
      note(k.code);
      return sendError(res, k.status, k.code);
    }
    const sp = await spend.reserve({
      provider: SHARED_IMAGE.provider,
      model: SHARED_IMAGE.model,
      kind: "character_ref",
    });
    if (sp.status !== "reserved") {
      const code = sp.status === "cap_reached" ? "ai_cap_reached" : "server_misconfigured";
      note(code);
      return sendError(res, AI_ERROR_STATUS[code], code);
    }
    // Not aborted when the client leaves: the owner is paying for this call (as for a try-on render).
    const out = await openAiGenerateCall({
      fetch: ai?.fetch ?? globalThis.fetch,
      key: k.key,
      model: SHARED_IMAGE.model,
      prompt: buildCharacterPrompt(characterId),
    });
    await spend.settle(sp.spendId, out.ok ? "ok" : out.code);
    if (!out.ok) {
      note(out.code);
      return sendError(
        res,
        AI_ERROR_STATUS[/** @type {keyof typeof AI_ERROR_STATUS} */ (out.code)] ?? 502,
        out.code,
      );
    }

    const version = (expected ?? 0) + 1;
    /** @type {{ driveFileId: string, bytes: number, mimeType: string }} */
    let stored;
    try {
      stored = await storeCharacterFile({
        drive,
        id: characterId,
        version,
        bytes: out.bytes,
        mimeType: out.mimeType,
      });
    } catch (err) {
      const code = /** @type {{ code?: string }} */ (err)?.code ?? "";
      note("store_failed", { driveCode: code });
      return DRIVE_CONFIG_CODES.includes(code)
        ? sendError(res, 503, "photos_unavailable")
        : sendError(res, 502, "character_store_failed");
    }
    newFileId = stored.driveFileId;

    const c = await characters.commit({
      id: characterId,
      expectedVersion: expected,
      driveFileId: stored.driveFileId,
      mimeType: stored.mimeType,
      bytes: stored.bytes,
      promptVersion: promptVersionOf(characterId),
      model: SHARED_IMAGE.model,
      actorUserId: userId,
    });
    if (!c.ok) {
      note("conflict");
      return sendError(res, 409, "conflict");
    }
    newFileId = null;
    note("ok", { version: c.version });
    return sendJson(res, 200, {
      id: characterId,
      version: c.version,
      ready: true,
      updatedAt: c.updatedAt,
    });
  } catch {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  } finally {
    // A file whose row never landed (lost race or failed commit) is removed; a committed one never is.
    if (newFileId) await drive.deleteFile(newFileId).catch(() => {});
    release();
  }
}
