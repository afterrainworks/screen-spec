#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
root=$(mktemp -d)
export RUN_AS="$(id -u):$(id -g)" BACKUP_SECONDS=10
export STATE="$root/first" COMPOSE_PROJECT_NAME="n31a-$$"
stack() { docker compose -f compose.yaml -f test.yaml "$@"; }
cleanup() {
  stack logs --tail 15 || true
  stack down || true
  rm -rf "$root"
}
trap cleanup EXIT
mkdir "$STATE"
(cd "$STATE" && bash "$OLDPWD/setup-test.sh")
docker compose -f compose.yaml config -q
launch() {
 stack up -d --wait --wait-timeout 90
 stack exec -T -d -w /srv/config app node /srv/next/n31/mock.mjs
 curl --retry 8 --retry-connrefused --cacert "$STATE/config/cert.pem" -fsS https://127.0.0.1:4318/ | grep -q /oidc/start
 stack exec -T app node next/n31/verify.mjs config/team.json "$@"
}
recover() {
  stack run --rm --no-deps -T backup node next/vault.mjs restore backups/copy.ssv secret/key data/fixture.sqlite
}
if [[ ${1:-} == --import ]]; then
  # Fresh configuration and TLS keys, no source database or running source stack.
  export STATE="$root/empty" COMPOSE_PROJECT_NAME="n31restore-$$"
  mkdir -p "$STATE/data" "$STATE/backups" "$STATE/secret"
  cp -r "$root/first/config" "$STATE/"
  cp "$RUNNER_TEMP/n31-restore/synthetic.ssv" "$STATE/backups/copy.ssv"
  umask 077
  printf '%s' "${SYNTHETIC_KEY:?}" | base64 -d > "$STATE/secret/key"
  unset SYNTHETIC_KEY
  recover
  launch --restored
  exit 0
fi
launch
# Only use an online snapshot completed after the last write.
sleep 1
touch "$root/marker"
for i in {1..45}; do
  archive=$(find "$STATE/backups" -name '*.ssv' -newer "$root/marker" -print -quit)
  test -z "$archive" || break
  sleep 1
done
test -s "$archive"
stack logs backup
stack down
export STATE="$root/second" COMPOSE_PROJECT_NAME="n31b-$$"
mkdir -p "$STATE/data" "$STATE/backups"
cp -r "$root/first/config" "$root/first/secret" "$STATE/"
cp "$archive" "$STATE/backups/copy.ssv"
recover
if recover; then echo "unexpected overwrite"; exit 1; fi
launch --restored
if [[ ${1:-} == --export ]]; then
  # Only this freshly generated synthetic fixture can enter the test artifact.
  cp "$archive" "$RUNNER_TEMP/synthetic.ssv"
  printf 'fixture_key=%s\n' "$(base64 -w0 "$STATE/secret/key")" >> "$GITHUB_OUTPUT"
fi
