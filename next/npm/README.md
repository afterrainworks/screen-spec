# @afterrainworks/screen-spec

Screen Spec のローカルWeb編集版です。先行版のため、非機密データによる評価に使ってください。

## 導入

先行版の更新を追う場合は `@next` を明示してください。検証した版は lockfile とともに固定し、再現時は `npm ci` を使います。

Node.js 22.13以上。対象プロジェクトで実行します。

```sh
npm install --save-dev --save-exact @afterrainworks/screen-spec@next
npx screen-spec-web
```

ブラウザで http://127.0.0.1:4317/ を開き、「画面を作成」から始めます。停止は Ctrl+C。開発用の別プロセスで起動し、既存アプリへのコード追加はありません。旧DSLのCLIは起動しません。

```sh
npx screen-spec-web --project my-project --port 4318
```

保存先はブラウザ内の localStorage と IndexedDB です。起動ディレクトリ・プロジェクト名・ポート・ブラウザプロファイルを揃えて再開します。既定のプロジェクト名はディレクトリ名です。端末やポートを変えるとデータは自動移行されません。ほかのサービスと同じポートを共有しないでください。サイトデータを消すと復旧できません。

画像登録・項目定義・イベント・模擬レビュー・承認版HTMLの出力を試せます。Figmaプラグインは試験版です。チーム共有、実際の承認権限、バックアップ、設計書のGit同期は未対応です。

[GitHub](https://github.com/afterrainworks/screen-spec) · [不具合報告](https://github.com/afterrainworks/screen-spec/issues)
