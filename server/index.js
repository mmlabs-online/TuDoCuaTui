// @ts-check
// Entry point: node server/index.js. Exit codes: 0 clean stop, 1 runtime failure, 2 configuration error.
// Logs fixed lines only; never DATABASE_URL, tokens or whole error objects.
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AiConfigError, initAi } from "./ai/config.js";
import { importKek } from "./ai/crypto.js";
import { createApp } from "./app.js";
import { startAccountDeletionTimer } from "./accountDeletion.js";
import { AuthConfigError, authLabel, createAuth, loadAuthConfig, ownerSubOf } from "./auth.js";
import { createPool } from "./db.js";
import { createDriveClient, DriveConfigError, loadDriveConfig } from "./drive.js";
import { IdentityConfigError } from "./identity.js";

/** @param {Record<string, unknown>} entry */
const log = (entry) => console.log(JSON.stringify(entry));

/** @param {unknown} err */
const fatal = (err) => {
  console.error(
    `fatal: unexpected error ${/** @type {{ code?: string }} */ (err)?.code ?? ""}`.trim(),
  );
  process.exit(1);
};
process.on("unhandledRejection", fatal);
process.on("uncaughtException", fatal);

let authConfig;
try {
  authConfig = loadAuthConfig(process.env);
} catch (err) {
  const known = err instanceof AuthConfigError || err instanceof IdentityConfigError;
  console.error(known ? `config error: ${err.message}` : "config error");
  process.exit(2);
}
const auth = createAuth(authConfig, { log });
console.log(`auth: ${authConfig.mode}`);

// Drive is not part of /readyz: a Drive outage must not take the whole app out of rotation.
/** @type {ReturnType<typeof createDriveClient> | null} */
let drive = null;
try {
  const driveConfig = loadDriveConfig(process.env);
  if (driveConfig.mode === "on") drive = createDriveClient({ config: driveConfig, log });
  console.log(drive ? "drive configured" : "drive not configured");
} catch (err) {
  console.error(err instanceof DriveConfigError ? `config error: ${err.message}` : "config error");
  process.exit(2);
}

/** @type {{ kek: import("./ai/crypto.js").AiKek, suggestProvider: "claude" | "gemini", claudeSuggestReady: boolean } | null} */
let ai = null;
try {
  const r = await initAi(process.env, { importKek });
  ai = r.ai;
  for (const l of r.lines) console.log(l);
} catch (err) {
  console.error(err instanceof AiConfigError ? `config error: ${err.message}` : "config error");
  process.exit(2);
}

const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? createPool(databaseUrl, log) : null;
if (!pool) console.log("database not configured");

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const port = Number(process.env.PORT ?? 3000);

const app = createApp({
  pool,
  distDir,
  ai,
  drive,
  auth,
  authMode: authLabel(authConfig),
  log,
  ownerSub: ownerSubOf(authConfig),
});
const server = http.createServer(app);
// Account deletion runner (F-1204.1): only with both the DB and Drive, so a purge never leaves files behind untagged.
const stopDeletions =
  pool && drive && app.accountDeletion
    ? startAccountDeletionTimer({ engine: /** @type {any} */ (app.accountDeletion), log })
    : null;
server.listen(port, "0.0.0.0", () => {
  const addr = server.address();
  console.log(`listening on :${typeof addr === "object" && addr ? addr.port : port}`);
});

async function shutdown() {
  const timer = setTimeout(() => process.exit(1), 10_000);
  timer.unref();
  server.close();
  server.closeIdleConnections();
  try {
    await stopDeletions?.();
    await pool?.end();
  } catch {
    // ignore: shutting down
  }
  process.exitCode = 0;
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
