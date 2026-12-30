# Screen Spec 利用ガイド

[本人限定の確認用サイト](https://afterrainworks-screen-spec-docs.memorablepistachio32.chatgpt.site/)

Node.js 24 と pnpm 11.25.0 を使い、handbook 内で実行します。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm exec astro preview
```

記事の正本は src/content/docs/ です。記事を追加するときは astro.config.mjs のナビゲーションと checks/site.mjs の期待値も更新します。検索はビルド時に Pagefind で生成します。静的出力 dist/ はドメインのルートに置き、記事と検索索引に同じアクセス制御を適用してください。

既存サイトの公開設定やアプリのワークスペースから独立しています。確認用サイトは別途デプロイします。先行版、クラウド検証、旧DSLの区別を維持してください。
