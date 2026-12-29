#!/usr/bin/env bash
# T-007/T-015: image checks shared by ci.yml and release.yml (Node server image, D26).
# usage: check-image.sh <image-ref>
#   EXPECTED_VERSION (env, default "dev") is the release tag the image must show (vX.Y.Z or dev).
#   CHECK_IMAGE_DATABASE_URL (env, CI only; release.yml never sets it): a throwaway Postgres URL reachable from
#   the host network. Enables the "db smoke" section (migrate + /readyz from inside the image).
set -uo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: check-image.sh <image-ref>" >&2
  exit 2
fi
IMAGE="$1"
ROOT=/app/dist
EXPECTED_VERSION="${EXPECTED_VERSION:-dev}"
if ! [[ "$EXPECTED_VERSION" =~ ^(dev|v[0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
  echo "::error::EXPECTED_VERSION must be dev or vX.Y.Z" >&2; exit 2
fi
NAME="tudocuatui-smoke-$$"
DBNAME="tudocuatui-dbsmoke-$$"
trap 'docker rm -f "$NAME" "$DBNAME" >/dev/null 2>&1' EXIT
# Identity config (T-019.9): not secret, only so the server starts. The JWKS is never fetched (no or malformed
# bearer = 401 before any fetch). TUDO_OWNER_SUB is not secret; this is a dummy v4 uuid.
ID=(-e MM_IDENTITY_ISSUER=https://api.mmlabs.online -e TUDO_OWNER_SUB=3f2b8c1e-5d4a-4c7b-9e6f-1a2b3c4d5e6f)

echo "== no secrets in image"
if docker image inspect "$IMAGE" --format '{{range .Config.Env}}{{println .}}{{end}}' \
  | cut -d= -f1 | grep -Ei 'KEY|SECRET|TOKEN|PASSWORD'; then
  echo "::error::secret-like env name in image"; exit 1
fi
if docker image inspect "$IMAGE" --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -q 'VITE_'; then
  echo "::error::VITE_ variable in image config"; exit 1
fi
if docker history --no-trunc "$IMAGE" | grep -q 'VITE_'; then
  echo "::error::VITE_ in image history"; exit 1
fi
user="$(docker image inspect "$IMAGE" --format '{{.Config.User}}')"
case "$user" in ""|0|root|0:*|root:*) echo "::error::image runs as root (user '$user')"; exit 1 ;; esac
found=$(docker run --rm --user 0 --entrypoint sh "$IMAGE" -c "find / -xdev -name '.env*' -not -path '/proc/*' 2>/dev/null; true")
if [ -n "$found" ]; then echo "::error::.env files in image: $found"; exit 1; fi
if docker run --rm --entrypoint sh "$IMAGE" -c "grep -rqE 'sb_secret_[A-Za-z0-9_-]{8,}' $ROOT"; then
  echo "::error::a secret key value (sb_secret_...) found in the served files"; exit 1
fi
if docker run --rm --entrypoint sh "$IMAGE" -c "grep -rqE 'GOCSPX-[A-Za-z0-9_-]{10,}|1//0[A-Za-z0-9_-]{20,}' /app/server /app/dist /app/package.json"; then
  echo "::error::a Google client secret or refresh token value found in the image"; exit 1
fi
maps=$(docker run --rm --entrypoint sh "$IMAGE" -c "find $ROOT -name '*.map'")
if [ -n "$maps" ]; then echo "::error::source maps in image: $maps"; exit 1; fi

echo "== image config"
cmd=$(docker image inspect "$IMAGE" --format '{{json .Config.Cmd}}')
if [ "$cmd" != '["node","server/index.js"]' ]; then
  echo "::error::image Cmd is $cmd, expected [\"node\",\"server/index.js\"]"; exit 1
fi
envs=$(docker image inspect "$IMAGE" --format '{{range .Config.Env}}{{println .}}{{end}}' \
  | grep -E '^(NODE_ENV|DATABASE_URL|MM_IDENTITY_|TUDO_|GOOGLE_|DRIVE_|AI_)' || true)
if [ "$envs" != "NODE_ENV=production" ]; then
  echo "::error::image env must set exactly NODE_ENV=production among app variables, got: $envs"; exit 1
fi
if ! docker image inspect "$IMAGE" --format '{{json .Config.ExposedPorts}}' | grep -q '"3000/tcp"'; then
  echo "::error::image does not expose 3000/tcp"; exit 1
fi

echo "== layout"
if ! docker run --rm --entrypoint sh "$IMAGE" -c '
  set -e
  grep -q "\"type\": *\"module\"" /app/package.json
  ls /app/db/migrations/*.sql >/dev/null
  test -d /app/node_modules/pg && test -d /app/node_modules/jose
  test -f /app/dist/index.html
  test ! -e /app/node_modules/vite && test ! -e /app/src && test ! -e /app/server/test
  test -z "$(find /app/server -name "*.test.*")"
'; then
  echo "::error::image layout is wrong (see docs: package.json type=module, migrations, pg/jose, dist; no vite, src, tests)"; exit 1
fi

echo "== bundle"
if docker run --rm --entrypoint sh "$IMAGE" -c "grep -rqi supabase $ROOT/assets"; then
  echo "::error::Supabase code in the bundle (removed in T-016)"; exit 1
fi

echo "== version"
got=$(docker run --rm --entrypoint sh "$IMAGE" -c "cat $ROOT/version.txt")
if [ "$got" != "$EXPECTED_VERSION" ]; then
  echo "::error::version.txt is '$got', expected '$EXPECTED_VERSION'"; exit 1
fi
if [ "$EXPECTED_VERSION" != dev ]; then
  if ! docker run --rm --entrypoint sh "$IMAGE" -c 'grep -rqF -- "$1" "$2"' _ "$EXPECTED_VERSION" "$ROOT/assets"; then
    echo "::error::$EXPECTED_VERSION not found in the bundle"; exit 1
  fi
fi

echo "== start checks"
# No network and a 30 s cap: each of these must exit 2 straight away.
expect_exit() { # <expected> <description> <docker run args...>
  local want="$1" what="$2"; shift 2
  timeout 30 docker run --rm --network none "$@" >/dev/null 2>&1
  local got=$?
  if [ "$got" -ne "$want" ]; then echo "::error::$what: exit $got, expected $want"; exit 1; fi
}
expect_exit 2 "server without identity config" "$IMAGE"
expect_exit 2 "server without TUDO_OWNER_SUB" -e MM_IDENTITY_ISSUER=https://api.mmlabs.online "$IMAGE"
expect_exit 2 "server with malformed TUDO_OWNER_SUB" -e MM_IDENTITY_ISSUER=https://api.mmlabs.online -e TUDO_OWNER_SUB=not-a-uuid "$IMAGE"
expect_exit 2 "server with nil TUDO_OWNER_SUB" -e MM_IDENTITY_ISSUER=https://api.mmlabs.online -e TUDO_OWNER_SUB=00000000-0000-0000-0000-000000000000 "$IMAGE"
expect_exit 2 "server with TUDO_AUTH_MODE=bogus" "${ID[@]}" -e TUDO_AUTH_MODE=bogus "$IMAGE"
expect_exit 2 "server with TUDO_AUTH_MODE=access (Access mode is gone)" "${ID[@]}" -e TUDO_AUTH_MODE=access "$IMAGE"
expect_exit 2 "identity mode without MM_IDENTITY_ISSUER" -e TUDO_AUTH_MODE=identity "$IMAGE"
expect_exit 2 "identity mode with a foreign issuer" -e TUDO_AUTH_MODE=identity -e MM_IDENTITY_ISSUER=https://evil.example -e TUDO_OWNER_SUB=3f2b8c1e-5d4a-4c7b-9e6f-1a2b3c4d5e6f "$IMAGE"
expect_exit 2 "identity mode with an http issuer" -e TUDO_AUTH_MODE=identity -e MM_IDENTITY_ISSUER=http://api.mmlabs.online -e TUDO_OWNER_SUB=3f2b8c1e-5d4a-4c7b-9e6f-1a2b3c4d5e6f "$IMAGE"
expect_exit 2 "migrate without DATABASE_URL" "$IMAGE" node server/migrate.js
expect_exit 2 "drive smoke without Google env" "$IMAGE" node server/drive-smoke.js
expect_exit 2 "server with partial Google config" "${ID[@]}" -e GOOGLE_CLIENT_ID=ci-dummy.apps.googleusercontent.com "$IMAGE"
expect_exit 2 "server with malformed AI_KEK" "${ID[@]}" -e AI_KEK=not-a-kek "$IMAGE"

# probe <path>: prints the HTTP status, then the body, fetched from inside the container.
probe() {
  docker exec "$1" node -e 'fetch("http://127.0.0.1:3000"+process.argv[1]).then(async r=>{console.log(r.status);process.stdout.write(await r.text())},()=>{console.log("000")})' "$2" 2>/dev/null
}
status() { probe "$1" "$2" | head -n 1; }

echo "== smoke"
# Same hardening and auth shape as the deployment compose file (explicit TUDO_AUTH_MODE=identity); no DB here,
# so /readyz must be 503. No network: no or malformed bearer is rejected before any JWKS fetch.
docker run -d --name "$NAME" --cap-drop ALL --security-opt no-new-privileges --network none \
  "${ID[@]}" -e TUDO_AUTH_MODE=identity "$IMAGE" >/dev/null

ok=0
for _ in $(seq 1 30); do
  if [ "$(status "$NAME" /healthz)" = 200 ]; then ok=1; break; fi
  sleep 1
done
docker logs "$NAME"
if [ "$ok" -ne 1 ]; then echo "::error::smoke failed: /healthz did not return 200"; exit 1; fi
if ! probe "$NAME" /healthz | grep -q '"auth":"identity"'; then
  echo "::error::smoke failed: /healthz does not report auth identity"; exit 1
fi
got=$(status "$NAME" /readyz)
if [ "$got" != 503 ]; then echo "::error::smoke failed: /readyz without a database is $got, expected 503"; exit 1; fi
if ! probe "$NAME" /some/deep/path | grep -q 'id="root"'; then
  echo "::error::smoke failed: a deep path did not return index.html"; exit 1
fi
got=$(status "$NAME" /assets/does-not-exist.js)
if [ "$got" != 404 ]; then echo "::error::smoke failed: a missing asset is $got, expected 404"; exit 1; fi
served=$(probe "$NAME" /version.txt | tail -n +2 | tr -d '\n')
if [ "$served" != "$EXPECTED_VERSION" ]; then
  echo "::error::smoke failed: served /version.txt is '$served', expected '$EXPECTED_VERSION'"; exit 1
fi
echo "== pwa"
# Catches Git LFS pointers and missing files in the real image (F-1001). No single quotes inside the script.
if ! docker exec "$NAME" node -e '
const fail = (m) => { console.log("::error::pwa: " + m); process.exit(1); };
const get = async (p) => {
  const r = await fetch("http://127.0.0.1:3000" + p);
  const type = r.headers.get("content-type") ?? "";
  const cache = r.headers.get("cache-control");
  return { status: r.status, type, cache, body: Buffer.from(await r.arrayBuffer()) };
};
(async () => {
  const sw = await get("/sw.js");
  if (sw.status !== 200 || !sw.type.startsWith("text/javascript") || sw.cache !== "no-cache")
    fail("/sw.js is " + sw.status + " " + sw.type + " " + sw.cache);
  // The removal release (README, "Rollback and the service worker") ships a self-destroying worker.
  const removal = sw.body.includes("self.registration.unregister()");
  if ((!removal && !sw.body.includes("index.html")) || sw.body.includes("version.txt"))
    fail("/sw.js must precache index.html (or remove itself) and not version.txt");
  const m = await get("/manifest.webmanifest");
  if (m.status !== 200 || m.type !== "application/manifest+json" || m.cache !== "no-cache")
    fail("/manifest.webmanifest is " + m.status + " " + m.type + " " + m.cache);
  const icons = JSON.parse(m.body.toString("utf8")).icons.map((i) => i.src);
  if (icons.length === 0) fail("the manifest lists no icons");
  for (const p of [...icons, "/icons/apple-touch-icon.png"]) {
    const icon = await get(p);
    if (icon.status !== 200 || icon.type !== "image/png" || icon.body.toString("hex", 0, 8) !== "89504e470d0a1a0a")
      fail(p + " is not a PNG: " + icon.status + " " + icon.type);
  }
  const missing = await get("/icons/missing.png");
  if (missing.status !== 404) fail("/icons/missing.png is " + missing.status + ", expected 404");
})().catch((e) => fail(e.message));
'; then
  echo "::error::smoke failed: PWA files are wrong"; exit 1
fi
got=$(status "$NAME" /api/items)
if [ "$got" != 401 ]; then echo "::error::smoke failed: /api/items without a bearer is $got, expected 401"; exit 1; fi
got=$(docker exec "$NAME" node -e 'fetch("http://127.0.0.1:3000/api/items",{headers:{authorization:"Bearer x.y.z"}}).then(r=>console.log(r.status),()=>console.log("000"))' 2>/dev/null)
if [ "$got" != 401 ]; then echo "::error::smoke failed: /api/items with a malformed bearer is $got, expected 401"; exit 1; fi
health=starting
for _ in $(seq 1 30); do
  health=$(docker inspect -f '{{.State.Health.Status}}' "$NAME")
  [ "$health" = healthy ] && break
  sleep 1
done
if [ "$health" != healthy ]; then echo "::error::image HEALTHCHECK is '$health', expected healthy"; exit 1; fi

if [ -n "${CHECK_IMAGE_DATABASE_URL:-}" ]; then
  echo "== db smoke"
  # The URL is never printed.
  if ! docker run --rm --network host -e DATABASE_URL="$CHECK_IMAGE_DATABASE_URL" "$IMAGE" node server/migrate.js; then
    echo "::error::db smoke: migrate failed inside the image"; exit 1
  fi
  again=$(docker run --rm --network host -e DATABASE_URL="$CHECK_IMAGE_DATABASE_URL" "$IMAGE" node server/migrate.js 2>&1)
  if ! printf '%s' "$again" | grep -q 'up to date'; then
    echo "::error::db smoke: second migrate run did not report 'up to date'"; exit 1
  fi
  # TUDO_AUTH_MODE unset here (defaults to identity); the main smoke sets it explicitly.
  docker run -d --name "$DBNAME" --network host -e DATABASE_URL="$CHECK_IMAGE_DATABASE_URL" \
    -e PORT=3000 "${ID[@]}" "$IMAGE" >/dev/null
  ok=0
  for _ in $(seq 1 30); do
    if [ "$(status "$DBNAME" /readyz)" = 200 ]; then ok=1; break; fi
    sleep 1
  done
  docker logs "$DBNAME" 2>&1 | grep -v DATABASE_URL
  if [ "$ok" -ne 1 ]; then echo "::error::db smoke: /readyz did not return 200"; exit 1; fi
  got=$(status "$DBNAME" /api/locations)
  if [ "$got" != 401 ]; then echo "::error::db smoke: /api/locations without a bearer is $got, expected 401"; exit 1; fi
fi
echo "image ok"
