# Web編集版の先行公開

対象は `afterrainworks/screen-spec` の `next/npm` のみ。ローカルWeb編集版を配布する。共同版は [導入キット](n29/README.md) を参照。

## 初回

1. GitHub Settings で移管先の所有者、Actions の利用許可、Pages の配信元（GitHub Actions）を確認する。デプロイ後に https://afterrainworks.github.io/screen-spec/ の導入案内を確認する。旧ビューアのURLは終了案内に置き換える。
2. npmで `@afterrainworks` の作成権限と2FAを確認する。GitHub組織とは独立している。
3. レビュー済みの main で Node 24.24.0、npm 11.5.1以上と zip を用意する。以下を順に実行し、配布対象とハッシュを確認してから公開する。旧所有者のアーカイブは使用しない。

```sh
cd next/npm
bash verify-pack.sh
npm login --registry=https://registry.npmjs.org/
npm whoami
file="afterrainworks-screen-spec-$(node -p 'require("./package.json").version').tgz"
npm publish "./$file" --access public --tag next --ignore-scripts --registry=https://registry.npmjs.org/
npm view @afterrainworks/screen-spec@next version dist.shasum repository.url
sha1sum "$file"
```

macOSでは sha512sum、sha1sum の代わりに shasum -a 512、shasum -a 1 を使える。

## 2回目以降

npmの対象パッケージの Settings → Trusted Publisher で GitHub Actions を選択する。Organization は `afterrainworks`、Repository は `screen-spec`、Workflow filename は `npm-preview.yml`、Environment は空欄。直接公開の `npm publish` を許可する。トークンの登録は不要。初回のOIDC公開予定に合わせて設定し、有効期限を確認する。

1. next/npm で `npm version 0.1.0-alpha.1 --no-git-tag-version` のように未使用の次版へ上げ、lockfile と一緒にPRでレビューする。
2. main に取り込んだコミットからタグ `screen-spec-v0.1.0-alpha.1` のようにバージョンを一致させ、GitHub Release の **Set as a pre-release** を選択して公開する。
3. Actions の verify が検証した同じアーカイブを publish が next タグで公開する。PRと手動実行は検証のみ。通常のリリースは対象外。失敗時は npm view で公開済みかを確認する。公開済みバージョンは再利用しない。
4. npmのprovenance、配布ハッシュ、クリーンな環境でのインストールと `npx screen-spec-web --version` を確認する。

[Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)
