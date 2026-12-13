// @ts-check
// Orphan sweep for Drive try-on renders (F-711.5.2): node server/render-sweep.js [--apply] [--grace-minutes N] [--max-delete N].
// Dry-run by default. Deletes only files tagged app=tudo-render that no tryon_renders row references (by drive_file_id or
// by renderId = row id) and that are older than the grace period; re-checks the DB before each delete. Never touches
// app=tudo photo files (that is photo-sweep.js, which never touches renders). Exit codes: 0 ok, 1 something failed,
// 2 bad usage or config. Lists the root and every user subfolder one level down; folders are never candidates.
// Global on purpose, never scoped by user_id: one Drive folder holds every user's files and the DB (all users) is the
// authority. It reads tryon_renders through withMaintenance(pool, "render-sweep") (SELECT-only policy
// render_sweep_read) and item_photos through the "photo-sweep" task (photo_sweep_read); it never writes rows.
// Stale and missing rows are only reported. Prints counts, codes and row uuids only: never a Drive id, user id, page
// token, secret or Google text.
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { createPool, withMaintenance } from "./db.js";
import {
  createDriveClient,
  DriveConfigError,
  DriveError,
  loadDriveConfig,
  renderFilesQuery,
  subfoldersQuery,
} from "./drive.js";
import { isUuid } from "./validate.js";

const MAX_PAGES = 1000;
const USAGE =
  "usage: render-sweep.js [--apply] [--grace-minutes 30..43200] [--max-delete 1..10000]";

/** @param {unknown} err */
const codeOf = (err) =>
  err instanceof DriveError
    ? err.code
    : typeof (/** @type {{ code?: unknown }} */ (err)?.code) === "string"
      ? /** @type {{ code: string }} */ (err).code
      : "error";

/**
 * @param {{
 *   drive: Pick<ReturnType<typeof createDriveClient>, "checkFolder" | "listFiles" | "deleteFile">,
 *   pool: { connect(): Promise<any> },
 *   folderId: string, apply?: boolean, graceMinutes?: number, maxDelete?: number,
 *   now?: () => number, log?: (line: string) => void,
 * }} o
 * @returns {Promise<number>}
 */
export async function runRenderSweep({
  drive,
  pool,
  folderId,
  apply = false,
  graceMinutes = 60,
  maxDelete = 50,
  now = Date.now,
  log = console.log,
}) {
  const graceMs = graceMinutes * 60_000;
  try {
    await drive.checkFolder();
  } catch (err) {
    log(`checkFolder: FAIL ${codeOf(err)}`);
    return 1;
  }

  /** @type {{ id: string, createdTime: number | null, appProperties: Record<string, string>, owner: string | null }[]} */
  const listed = [];
  const listedIds = new Set();
  let pages = 0;
  let folders = 0;
  /** One listing with the shared page budget and a seen-token guard. @param {string} q */
  const listAll = async (q) => {
    const seen = new Set();
    /** @type {string | undefined} */
    let pageToken;
    const out = [];
    do {
      if (++pages > MAX_PAGES) throw new DriveError("drive_bad_response");
      const page = await drive.listFiles({ q, pageToken });
      out.push(...page.files);
      pageToken = page.nextPageToken;
      if (pageToken !== undefined) {
        if (seen.has(pageToken)) throw new DriveError("drive_bad_response");
        seen.add(pageToken);
      }
    } while (pageToken !== undefined);
    return out;
  };
  try {
    const subfolders = await listAll(subfoldersQuery(folderId));
    folders = subfolders.length;
    /** @type {{ id: string, owner: string | null }[]} */
    const parents = [{ id: folderId, owner: null }];
    for (const s of subfolders) {
      const u = s.appProperties.userId;
      parents.push({ id: s.id, owner: isUuid(u) ? u : "?" });
    }
    for (const parent of parents) {
      for (const f of await listAll(renderFilesQuery(parent.id))) {
        if (listedIds.has(f.id)) continue;
        listedIds.add(f.id);
        listed.push({ ...f, owner: parent.owner });
      }
    }
  } catch (err) {
    log(`list: FAIL ${codeOf(err)}`);
    return 1;
  }

  const t = now();
  /** @type {{ id: string, user_id: string, state: string, drive_file_id: string | null, photo_ids: string[], claim_expires_at: Date | null, ready_at: Date | null }[]} */
  let rows;
  /** @type {Set<string>} */
  let photoPairs = new Set();
  try {
    rows = (
      await withMaintenance(pool, "render-sweep", (c) =>
        c.query(
          "select id, user_id, state, drive_file_id, photo_ids, claim_expires_at, ready_at from tryon_renders",
        ),
      )
    ).rows;
    const photoIds = [
      ...new Set(
        rows
          .filter((r) => r.state === "ready" && r.ready_at && t - r.ready_at.getTime() >= graceMs)
          .flatMap((r) => r.photo_ids),
      ),
    ];
    if (photoIds.length > 0) {
      const found = await withMaintenance(pool, "photo-sweep", (c) =>
        c.query("select id, user_id from item_photos where id = any($1::uuid[])", [photoIds]),
      );
      photoPairs = new Set(
        found.rows.map(
          (/** @type {{ id: string, user_id: string }} */ p) => `${p.user_id}:${p.id}`,
        ),
      );
    }
  } catch (err) {
    log(`db: FAIL ${codeOf(err)}`);
    return 1;
  }

  const byFile = new Map(rows.filter((r) => r.drive_file_id).map((r) => [r.drive_file_id, r]));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const count = {
    referenced: 0,
    pending: 0,
    duplicate: 0,
    young: 0,
    untagged: 0,
    mismatch: 0,
    misplaced: 0,
    no_time: 0,
  };
  /** @type {typeof listed} */
  const candidates = [];
  /** @param {{ appProperties: Record<string, string> }} f */
  const label = (f) => (isUuid(f.appProperties.renderId) ? f.appProperties.renderId : "-");
  for (const f of listed) {
    const { renderId, userId } = f.appProperties;
    const row = isUuid(renderId) ? byId.get(renderId) : undefined;
    if (f.appProperties.app !== "tudo-render") count.untagged++;
    else if (byFile.has(f.id)) count.referenced++;
    else if (row) {
      if (row.state === "pending") count.pending++;
      else count.duplicate++;
    } else if (f.owner === null) {
      count.misplaced++;
      log(`keep ${label(f)}: misplaced`);
    } else if (!isUuid(renderId) || !isUuid(userId) || f.owner !== userId) {
      count.mismatch++;
      log(`keep ${label(f)}: mismatch`);
    } else if (f.createdTime === null) count.no_time++;
    else if (t - f.createdTime < graceMs) count.young++;
    else candidates.push(f);
  }

  let failed = false;
  let deleted = 0;
  let failedDeletes = 0;
  if (candidates.length > 0 && count.referenced + count.pending + count.duplicate === 0) {
    // No listed render file is matched by a row: likely a wrong or empty DATABASE_URL, so every file would look orphaned.
    log("refusing: no listed render file is referenced (check DATABASE_URL)");
    if (apply) failed = true;
  }
  if (apply && failed) {
    // refused above: delete nothing
  } else if (apply && candidates.length > maxDelete) {
    log(
      `too many candidates: ${candidates.length} > ${maxDelete} (rerun with --max-delete ${candidates.length})`,
    );
    failed = true;
  } else {
    for (const f of candidates) {
      if (!apply) {
        log(`would delete ${label(f)}`);
        continue;
      }
      try {
        const again = await withMaintenance(pool, "render-sweep", (c) =>
          c.query("select 1 from tryon_renders where drive_file_id = $1 or id = $2", [
            f.id,
            f.appProperties.renderId,
          ]),
        );
        if (again.rows.length > 0) {
          log(`keep ${label(f)}: referenced`);
          continue;
        }
        await drive.deleteFile(f.id);
        deleted++;
        log(`delete ${label(f)}: ok`);
      } catch (err) {
        failedDeletes++;
        failed = true;
        log(`delete ${label(f)}: FAIL ${codeOf(err)}`);
      }
    }
  }

  // Reports only: rows are never written or deleted here.
  let missing = 0;
  let stale = 0;
  let stalePending = 0;
  for (const r of rows) {
    if (r.state === "pending") {
      if (r.claim_expires_at && t - r.claim_expires_at.getTime() >= graceMs) {
        stalePending++;
        log(`stale pending ${r.id}`);
      }
      continue;
    }
    if (!r.ready_at || t - r.ready_at.getTime() < graceMs) continue;
    if (r.drive_file_id && !listedIds.has(r.drive_file_id)) {
      missing++;
      log(`missing file for render ${r.id}`);
    }
    if (r.photo_ids.some((p) => !photoPairs.has(`${r.user_id}:${p}`))) {
      stale++;
      log(`stale render ${r.id}`);
    }
  }

  log(
    `listed ${listed.length} (${pages} pages), folders ${folders}, referenced ${count.referenced}, pending ${count.pending}, ` +
      `duplicate ${count.duplicate}, young ${count.young}, untagged ${count.untagged}, mismatch ${count.mismatch}, ` +
      `misplaced ${count.misplaced}, no_time ${count.no_time}, candidates ${candidates.length}, ` +
      `deleted ${deleted}, failed ${failedDeletes}, missing ${missing}, stale ${stale}, stale_pending ${stalePending}, ` +
      `mode ${apply ? "apply" : "dry-run"}`,
  );
  return failed ? 1 : 0;
}

/**
 * @param {string | undefined} v @param {number} min @param {number} max @param {number} dflt
 * @returns {number | null} null when invalid
 */
function intFlag(v, min, max, dflt) {
  if (v === undefined) return dflt;
  if (!/^\d{1,9}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}

/**
 * CLI logic: returns the exit code.
 * @param {{ argv?: string[], env?: Record<string, string | undefined>, log?: (line: string) => void,
 *   error?: (line: string) => void, makeClient?: typeof createDriveClient,
 *   makePool?: (url: string) => ReturnType<typeof createPool>, now?: () => number }} [o]
 */
export async function main({
  argv = process.argv.slice(2),
  env = process.env,
  log = console.log,
  error = console.error,
  makeClient = createDriveClient,
  makePool = createPool,
  now = Date.now,
} = {}) {
  /** @type {ReturnType<typeof parseArgs>["values"]} */
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        apply: { type: "boolean" },
        "grace-minutes": { type: "string" },
        "max-delete": { type: "string" },
      },
    }));
  } catch {
    error(USAGE);
    return 2;
  }
  const graceMinutes = intFlag(
    /** @type {string | undefined} */ (values["grace-minutes"]),
    30,
    43200,
    60,
  );
  const maxDelete = intFlag(/** @type {string | undefined} */ (values["max-delete"]), 1, 10000, 50);
  if (graceMinutes === null || maxDelete === null) {
    error(USAGE);
    return 2;
  }
  /** @type {ReturnType<typeof loadDriveConfig>} */
  let config;
  try {
    config = loadDriveConfig(env);
  } catch (err) {
    error(err instanceof DriveConfigError ? `config error: ${err.message}` : "sweep failed");
    return err instanceof DriveConfigError ? 2 : 1;
  }
  if (config.mode === "off") {
    error("drive not configured");
    return 2;
  }
  if (!env.DATABASE_URL) {
    error("DATABASE_URL is not set");
    return 2;
  }
  /** @type {ReturnType<typeof createPool> | undefined} */
  let pool;
  try {
    pool = makePool(env.DATABASE_URL);
    return await runRenderSweep({
      drive: makeClient({ config }),
      pool,
      folderId: config.folderId,
      apply: values.apply === true,
      graceMinutes,
      maxDelete,
      now,
      log,
    });
  } catch {
    error("sweep failed");
    return 1;
  } finally {
    await pool?.end().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
