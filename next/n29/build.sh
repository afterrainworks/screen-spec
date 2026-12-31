#!/usr/bin/env bash
# Build from committed sources only. Never run unpinned pull request code.
set -euo pipefail
cd "$(dirname "$0")/../.."
pin=559fe36926fbd4e8fe50cb07044f999cd9588b8d
if ! git cat-file -e "$pin^{commit}" 2>/dev/null; then
  git fetch --no-tags origin "$pin"
fi
out=$(mktemp -d)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/local" "$work/team"
git archive HEAD next/npm | tar xf - -C "$work/local"
git archive "$pin" next/npm next/team.node-test.mjs next/vault.mjs next/ACCEPTANCE.md | tar xf - -C "$work/team"
(cd "$work/local/next/npm" && bash verify-pack.sh && cp afterrainworks-screen-spec-*.tgz "$out/")
(cd "$work/team/next/npm" && npm ci --ignore-scripts && npm run build)
(cd "$work/team" && tar cf - next/{team.node-test.mjs,vault.mjs,ACCEPTANCE.md} next/npm/{THIRD_PARTY_NOTICES.txt,bin/team.mjs,pictures.mjs,contract.mjs,web/index.html,web/Screen-Spec-Figma.zip}) | tar xf - -C "$out"
cp next/n29/{README.md,serve.mjs,check.mjs} "$out/"
printf 'local %s\nteam %s\n' "$(git rev-parse HEAD)" "$pin" > "$out/SOURCES"
(cd "$out" && shasum -a 512 *.tgz > SHA512SUMS && zip -Xqr "$work/kit.zip" .)
mv "$work/kit.zip" "$out/Screen-Spec-N29.zip"
echo "$out/Screen-Spec-N29.zip"
