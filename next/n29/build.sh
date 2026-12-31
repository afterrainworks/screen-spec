#!/usr/bin/env bash
# Build both editors from one committed snapshot, never from a live data directory.
set -euo pipefail
cd "$(dirname "$0")/../.."
sha=$(git rev-parse HEAD)
out=$(mktemp -d)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive "$sha" next/npm next/storage/editor-src next/n29 next/team.node-test.mjs next/vault.mjs next/ACCEPTANCE.md | tar xf - -C "$work"
cd "$work"
(cd next/npm && bash verify-pack.sh && cp afterrainworks-screen-spec-*.tgz "$out/")
tar cf - next/{team.node-test.mjs,vault.mjs,ACCEPTANCE.md,storage/editor-src/release.mjs} next/npm/{THIRD_PARTY_NOTICES.txt,bin/team.mjs,pictures.mjs,contract.mjs,web/index.html,web/Screen-Spec-Figma.zip} | tar xf - -C "$out"
cp next/n29/{README.md,serve.mjs,check.mjs,orders.mjs} "$out/"
printf 'local %s\nteam %s\n' "$sha" "$sha" > "$out/SOURCES"
cd "$out"
shasum -a 512 *.tgz > SHA512SUMS
node check.mjs
node orders.mjs
zip -Xqr "$work/kit.zip" .
mv "$work/kit.zip" "$out/Screen-Spec-N29.1.zip"
echo "$out/Screen-Spec-N29.1.zip"
