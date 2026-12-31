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

既存サイトの公開設定やアプリのワークスペースから独立しています。確認用サイトは別途デプロイします。ローカル先行版と限定クラウド検証の区別を維持してください。

## 更新時の検査

Node.js 24 と pnpm 11.25.0 を使います。ビルド後の検査ではブラウザの実行ファイルを指定します。

```sh
CHROME_PATH="$(command -v google-chrome)" pnpm browser
pnpm links
```

9幅でメニュー、検索、各記事の表示と同一ページのリンクを確認します。4幅では axe-core とパネルの配色・面積をPNGで検査します。文章の改行やページ全体の印象は別途目視します。外部リンクは許可したホストの応答だけを検査し、404・410を失敗、認証やリダイレクトを要確認とします。非公開リポジトリで404が返る場合は権限を確認してください。

記事のMarkdownはビルド時に同じサイトの /plain/ 以下にUTF-8 BOM付きで出力します。ダウンロード後も日本語の文字コードを判別できるようにし、元の記事は通常のUTF-8のまま管理します。閲覧権限を維持し、他製品の本文を混ぜません。llms.txt は現時点では見送ります。本人限定サイトで外部の自動取得を前提にせず、必要な記事だけを利用者が選んで扱えるようにするためです。
