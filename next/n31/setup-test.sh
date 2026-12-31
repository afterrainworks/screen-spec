#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p config data backups secret
(cd data && node "$root/team.node-test.mjs" --fixture)
node "$root/vault.mjs" keygen secret/key
cd config
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=IP:127.0.0.1 -keyout key.pem -out cert.pem 2>/dev/null
node --input-type=module <<'JS'
import fs from 'node:fs'
const {users}=JSON.parse(fs.readFileSync('../data/fixture.json'))
for(const u of users){delete u.passwordHash;u.sub=u.user}
for(const sub of ['bad-nonce','bad-signature','bad-aud'])users.push({user:sub,sub,role:'reader',project:'EC'})
fs.writeFileSync('team.json',JSON.stringify({users,database:'../data/fixture.sqlite',tls:{key:'key.pem',cert:'cert.pem'},oidc:{issuer:'https://127.0.0.1:4499',origin:'https://127.0.0.1:4318',clientId:'screen',clientSecret:'test-only'}}))
JS
