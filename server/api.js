// @ts-check
// /api router. Called by app.js only after the auth check, with the raw pathname (never decoded).
import { handleAdminAiConfig } from "./ai/adminAiConfigRoutes.js";
import { handleAdminAudit } from "./ai/adminAuditRoutes.js";
import { handleAdminAccountDetail, handleAdminAccounts } from "./adminAccountRoutes.js";
import { handleAdminDeletion } from "./adminDeletionRoutes.js";
import { handleAdminCredits } from "./ai/adminCreditRoutes.js";
import { handleAdminAiKeys } from "./ai/adminRoutes.js";
import { handleAdminCharacters, handleCharacters } from "./ai/characterRoutes.js";
import { handleAiCredits } from "./ai/creditsRoute.js";
import { handleAiSettings } from "./ai/routes.js";
import { handleRenderLookup } from "./ai/renderLookup.js";
import { handleRender } from "./ai/renderRoute.js";
import { deleteRenderFiles } from "./ai/renderFiles.js";
import { serveRender } from "./ai/renderServe.js";
import { handleSuggestOutfits } from "./ai/suggestOutfits.js";
import { handleTagPhoto } from "./ai/tagPhoto.js";
import { handleBackup } from "./backup.js";
import { canAdmin, isOwner, isOwnerOnlyRoute, meBody } from "./me.js";
import { dbLogFields, mapDbError } from "./errors.js";
import { readJson, sendError, sendJson } from "./http.js";
import { deleteDriveFiles, handlePhoto, servePhoto } from "./photos.js";
import { listItems, listLocations, removeItem, saveItem, wearItem } from "./items.js";
import { handleWeather } from "./weather.js";
import { isUuid, parseItemInput, parseWearInput } from "./validate.js";

/** @param {string[]} parts @returns {{ route: string, allow: string } | null} */
function match(parts) {
  const [empty, api, a, b, c] = parts;
  if (empty !== "" || api !== "api") return null;
  if (parts.length === 3 && a === "items") return { route: "/api/items", allow: "GET" };
  if (parts.length === 3 && a === "locations") return { route: "/api/locations", allow: "GET" };
  if (parts.length === 3 && a === "backup") return { route: "/api/backup", allow: "GET" };
  if (parts.length === 3 && a === "weather") return { route: "/api/weather", allow: "GET" };
  if (parts.length === 3 && a === "restore") return { route: "/api/restore", allow: "POST" };
  if (parts.length === 3 && a === "ai-settings") {
    return { route: "/api/ai-settings", allow: "GET, PUT" };
  }
  if (parts.length === 4 && a === "ai-settings" && b === "key") {
    return { route: "/api/ai-settings/key", allow: "DELETE" };
  }
  if (parts.length === 4 && a === "ai" && b === "credits") {
    return { route: "/api/ai/credits", allow: "GET" };
  }
  if (parts.length === 4 && a === "ai" && b === "tag-photo") {
    return { route: "/api/ai/tag-photo", allow: "POST" };
  }
  if (parts.length === 4 && a === "ai" && b === "suggest-outfits") {
    return { route: "/api/ai/suggest-outfits", allow: "POST" };
  }
  if (parts.length === 4 && a === "ai" && b === "render") {
    return { route: "/api/ai/render", allow: "GET, POST" };
  }
  if (parts.length === 4 && a === "auth" && b === "me") {
    return { route: "/api/auth/me", allow: "GET" };
  }
  if (parts.length === 4 && a === "admin" && b === "ai-keys") {
    return { route: "/api/admin/ai-keys", allow: "GET" };
  }
  if (parts.length === 5 && a === "admin" && b === "ai-keys" && c) {
    return { route: "/api/admin/ai-keys/:provider", allow: "PUT, DELETE" };
  }
  if (parts.length === 6 && a === "admin" && b === "ai-keys" && c && parts[5] === "test") {
    return { route: "/api/admin/ai-keys/:provider/test", allow: "POST" };
  }
  if (a === "admin" && b === "credits") {
    if (parts.length === 5 && c === "settings") {
      return { route: "/api/admin/credits/settings", allow: "GET, PUT" };
    }
    if (parts.length === 5 && c === "pending") {
      return { route: "/api/admin/credits/pending", allow: "GET" };
    }
    if (parts.length === 7 && c === "pending" && parts[5] && parts[6] === "approve") {
      return { route: "/api/admin/credits/pending/:userId/approve", allow: "POST" };
    }
    if (parts.length === 7 && c === "users" && parts[5] && parts[6] === "grants") {
      return { route: "/api/admin/credits/users/:userId/grants", allow: "POST" };
    }
  }
  if (parts.length === 3 && a === "characters") return { route: "/api/characters", allow: "GET" };
  if (parts.length === 4 && a === "admin" && b === "characters") {
    return { route: "/api/admin/characters", allow: "GET" };
  }
  if (parts.length === 6 && a === "admin" && b === "characters" && c && parts[5] === "generate") {
    return { route: "/api/admin/characters/:id/generate", allow: "POST" };
  }
  if (parts.length === 4 && a === "admin" && b === "accounts") {
    return { route: "/api/admin/accounts", allow: "GET" };
  }
  if (parts.length === 5 && a === "admin" && b === "accounts" && c) {
    return { route: "/api/admin/accounts/:userId", allow: "GET" };
  }
  if (parts.length === 6 && a === "admin" && b === "accounts" && c && parts[5] === "deletion") {
    return { route: "/api/admin/accounts/:userId/deletion", allow: "GET, PUT, DELETE" };
  }
  if (parts.length === 4 && a === "admin" && b === "audit") {
    return { route: "/api/admin/audit", allow: "GET" };
  }
  if (parts.length === 4 && a === "admin" && b === "ai-config") {
    return { route: "/api/admin/ai-config", allow: "GET, PUT" };
  }
  if (parts.length === 4 && a === "admin" && b === "spend") {
    return { route: "/api/admin/spend", allow: "GET" };
  }
  if (parts.length === 4 && a === "items" && b) {
    return { route: "/api/items/:id", allow: "PUT, DELETE" };
  }
  if (parts.length === 4 && a === "photos" && b) return { route: "/api/photos/:id", allow: "GET" };
  if (parts.length === 4 && a === "renders" && b)
    return { route: "/api/renders/:id", allow: "GET" };
  if (parts.length === 5 && a === "items" && b && c === "photo") {
    return { route: "/api/items/:id/photo", allow: "PUT, DELETE" };
  }
  if (parts.length === 5 && a === "items" && b && c === "wear") {
    return { route: "/api/items/:id/wear", allow: "POST" };
  }
  return null;
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   pool: import("./items.js").Pool | null,
 *   userId: import("./user.js").UserId,
 *   email: string | null,
 *   isAdmin?: boolean,
 *   ownerSub: import("./user.js").UserId | null,
 *   creditAdmin: ReturnType<typeof import("./ai/creditAdmin.js").createCreditAdmin> | null,
 *   spendMeter: import("./ai/spend.js").SpendMeter | null,
 *   adminAudit: ReturnType<typeof import("./ai/adminAudit.js").createAdminAuditLog> | null,
 *   accounts: ReturnType<typeof import("./accounts.js").createAccountStore> | null,
 *   accountDeletion?: { isWriteBlocked(userId: string): Promise<boolean> } | null,
 *   characters: ReturnType<typeof import("./ai/characterStore.js").createCharacterStore> | null,
 *   characterSlots: { tryAcquire(userId: string): (() => void) | null },
 *   ai: import("./ai/routes.js").AiContext | null,
 *   drive: ReturnType<typeof import("./drive.js").createDriveClient> | null,
 *   folders: ReturnType<typeof import("./driveFolders.js").createFolderResolver> | null,
 *   photoSlots: { tryAcquire(userId: string): (() => void) | null },
 *   photoQuota: ReturnType<typeof import("./photoQuota.js").createPhotoQuota>,
 *   backup: Parameters<typeof handleBackup>[2]["backup"],
 *   weather: Parameters<typeof handleWeather>[2]["weather"],
 *   bodyTimeouts: { totalMs: number, idleMs: number },
 *   pathname: string, query: string, id: string,
 *   log: (entry: Record<string, unknown>) => void, now: () => number,
 *   setRoute: (template: string) => void,
 * }} ctx
 */
export async function handleApi(
  req,
  res,
  {
    pool,
    userId,
    email,
    isAdmin,
    ownerSub,
    creditAdmin,
    spendMeter,
    adminAudit,
    accounts,
    accountDeletion,
    characters,
    characterSlots,
    ai,
    drive,
    folders,
    photoSlots,
    photoQuota,
    backup,
    weather,
    bodyTimeouts,
    pathname,
    query,
    id,
    log,
    now,
    setRoute,
  },
) {
  const parts = pathname.split("/");
  // Every /api/admin/* path, method and shape is admin-or-owner: others get 403 before any route matching (F-706.5).
  if (
    parts[0] === "" &&
    parts[1] === "api" &&
    parts[2] === "admin" &&
    !canAdmin(userId, ownerSub, isAdmin)
  ) {
    setRoute("/api/admin");
    log({ event: "admin", id, code: "forbidden" });
    return sendError(res, 403, "forbidden");
  }
  const m = match(parts);
  if (!m) {
    setRoute("/api");
    return sendError(res, 404, "not_found");
  }
  setRoute(m.route);
  const method = req.method ?? "";
  if (!m.allow.split(", ").includes(method)) {
    return sendError(res, 405, "method_not_allowed", {}, { Allow: m.allow });
  }
  const write = method !== "GET";
  const site = req.headers["sec-fetch-site"];
  if (write && (site === "cross-site" || site === "same-site")) {
    return sendError(res, 403, "forbidden_origin");
  }
  // F-1204.1 (OQ-31): a user with a scheduled or purging deletion cannot write. GET is never gated.
  if (write && accountDeletion && !isOwner(userId, ownerSub)) {
    let blocked;
    try {
      blocked = await accountDeletion.isWriteBlocked(userId);
    } catch (err) {
      log({ event: "account_deletion_gate", id, code: /** @type {any} */ (err)?.code ?? "error" });
      return sendError(res, 503, "db_unavailable");
    }
    if (blocked) {
      log({ event: "account_deletion_gate", id, code: "blocked" });
      return sendError(res, 403, "account_deletion_pending");
    }
  }
  if (isOwnerOnlyRoute(m.route, method) && !isOwner(userId, ownerSub)) {
    log({ event: "admin", id, code: "owner_only" });
    return sendError(res, 403, "forbidden");
  }
  if (m.route === "/api/backup" || m.route === "/api/restore") {
    return await handleBackup(req, res, { route: m.route, pool, userId, id, backup, log, now });
  }
  if (m.route.startsWith("/api/ai-settings")) {
    return await handleAiSettings(req, res, { route: m.route, ai, userId, id, log });
  }
  if (m.route === "/api/weather") {
    return await handleWeather(req, res, { weather, userId, query, id, log });
  }
  if (m.route === "/api/admin/accounts") {
    return await handleAdminAccounts(req, res, {
      query,
      userId,
      isAdmin,
      ownerSub,
      accounts,
      photoCap: (uid) => photoQuota.storedCap(uid),
      id,
      log,
    });
  }
  if (m.route === "/api/admin/accounts/:userId") {
    return await handleAdminAccountDetail(req, res, {
      query,
      targetId: parts[4] ?? "",
      userId,
      isAdmin,
      ownerSub,
      accounts,
      photoCap: (uid) => photoQuota.storedCap(uid),
      id,
      log,
    });
  }
  if (m.route === "/api/admin/accounts/:userId/deletion") {
    return await handleAdminDeletion(req, res, {
      parts,
      userId,
      isAdmin,
      ownerSub,
      accountDeletion,
      id,
      log,
    });
  }
  if (m.route === "/api/admin/audit") {
    return await handleAdminAudit(req, res, {
      query,
      userId,
      isAdmin,
      ownerSub,
      adminAudit,
      id,
      log,
    });
  }
  if (m.route === "/api/admin/ai-config") {
    return await handleAdminAiConfig(req, res, {
      userId,
      isAdmin,
      ownerSub,
      aiConfig: ai?.aiConfig ?? null,
      id,
      log,
    });
  }
  if (m.route.startsWith("/api/admin/credits") || m.route === "/api/admin/spend") {
    return await handleAdminCredits(req, res, {
      route: m.route,
      parts,
      userId,
      isAdmin,
      ownerSub,
      creditAdmin,
      spendMeter,
      id,
      log,
    });
  }
  if (m.route.startsWith("/api/admin/ai-keys")) {
    return await handleAdminAiKeys(req, res, {
      parts,
      userId,
      isAdmin,
      ownerSub,
      appKeys: ai?.appKeys ?? null,
      id,
      log,
    });
  }
  if (m.route === "/api/characters")
    return await handleCharacters(req, res, { pool, userId, id, log });
  if (m.route.startsWith("/api/admin/characters")) {
    return await handleAdminCharacters(req, res, {
      parts,
      userId,
      isAdmin,
      ownerSub,
      characters,
      characterSlots,
      ai,
      drive,
      id,
      log,
    });
  }
  if (m.route === "/api/ai/credits")
    return await handleAiCredits(req, res, { ai, userId, id, log });
  if (m.route === "/api/ai/tag-photo")
    return await handleTagPhoto(req, res, { ai, userId, id, log });
  if (m.route === "/api/ai/suggest-outfits") {
    return await handleSuggestOutfits(req, res, { ai, pool, userId, id, log, now });
  }
  if (m.route === "/api/ai/render") {
    if (method === "GET") {
      return await handleRenderLookup(req, res, { ai, pool, userId, query, id, log });
    }
    return await handleRender(req, res, { ai, pool, drive, folders, userId, id, log });
  }
  if (m.route === "/api/auth/me") {
    // D61: sign-in records the account row; fail-open, never changes the response.
    if (accounts) {
      await accounts
        .touch(userId, email, { isAdmin: isAdmin === true })
        .catch((err) => log({ event: "account_touch", id, code: err?.code ?? "error" }));
    }
    return sendJson(res, 200, meBody({ userId, email, ownerSub, isAdmin }));
  }
  const itemId = parts[3];
  if (itemId !== undefined && !isUuid(itemId)) {
    return sendError(res, 400, "invalid_input", { field: "id", reason: "idInvalid" });
  }
  if (m.route === "/api/photos/:id") {
    return await servePhoto(req, res, {
      pool,
      userId,
      drive,
      photoId: /** @type {string} */ (itemId),
      id,
      log,
    });
  }
  if (m.route === "/api/renders/:id") {
    return await serveRender(req, res, {
      pool,
      userId,
      drive,
      renderId: /** @type {string} */ (itemId),
      id,
      log,
    });
  }
  if (m.route === "/api/items/:id/photo") {
    return handlePhoto(req, res, {
      pool,
      userId,
      drive,
      folders,
      photoSlots,
      photoQuota,
      bodyTimeouts,
      itemId: /** @type {string} */ (itemId),
      query,
      id,
      log,
    });
  }

  /** @type {unknown} */
  let input;
  if (method === "PUT" || method === "POST") {
    const body = await readJson(req);
    if (!body.ok) {
      /** @type {Record<string, string>} */
      const headers = body.status === 413 ? { Connection: "close" } : {};
      // The rest of an over-cap upload is never read: close the socket once the 413 is flushed.
      if (body.status === 413) res.once("finish", () => req.socket.destroy());
      return sendError(res, body.status, body.code, {}, headers);
    }
    const parsed =
      method === "PUT" ? parseItemInput(body.value) : parseWearInput(body.value, now());
    if (!parsed.ok) {
      return sendError(res, 400, "invalid_input", { field: parsed.field, reason: parsed.reason });
    }
    input = parsed.value;
  }
  if (!pool) return sendError(res, 503, "db_unavailable");

  try {
    if (m.route === "/api/items" || m.route === "/api/locations") {
      return m.route === "/api/items"
        ? sendJson(res, 200, { items: await listItems(pool, userId) })
        : sendJson(res, 200, { locations: await listLocations(pool, userId) });
    }
    if (method === "DELETE") {
      const { photos, renders } = await removeItem(pool, userId, itemId);
      await deleteDriveFiles(drive, photos, log);
      await deleteRenderFiles(drive, renders, log);
      res.writeHead(204, { "Cache-Control": "no-store" });
      return res.end();
    }
    if (method === "PUT") {
      const item = await saveItem(pool, userId, itemId, /** @type {Record<string, any>} */ (input));
      return item ? sendJson(res, 200, { item }) : sendError(res, 404, "not_found");
    }
    const w = /** @type {{ delta: 1 | -1, today: string }} */ (input);
    const stats = await wearItem(pool, userId, itemId, w.delta, w.today);
    return stats ? sendJson(res, 200, stats) : sendError(res, 404, "not_found");
  } catch (err) {
    const mapped = mapDbError(err);
    log({ event: "db_error", id, ...dbLogFields(err) });
    const extra = mapped.code === "internal" ? { requestId: id } : {};
    return sendError(res, mapped.status, mapped.code, extra);
  }
}
