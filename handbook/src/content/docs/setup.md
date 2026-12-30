---
title: ソースから起動する
description: npmでの配布を待たずに、GitHubのソースからローカルWeb編集版を起動できます。最初のビルドにはネット接続が必要です。
---

## 準備する

Git、Node.js 24、npm 11、zip コマンドが使える macOS または Linux を想定します。作業用の空のディレクトリで実行してください。GitHubの読み取り権限が必要です。

```sh wrap
git clone https://github.com/afterrainworks/screen-spec.git
cd screen-spec/next/npm
npm ci --ignore-scripts --no-fund --no-audit
npm run build
node bin/web.mjs --project practice
```

ターミナルに表示された `http://127.0.0.1:4317/` をブラウザで開き、[注文確認を作成する](/#注文確認を作成する)に進みます。練習用の画面名だけを使います。

## 再開する

停止は Ctrl+C。次回は同じ `screen-spec/next/npm` で最後の行だけを実行し、同じブラウザで開きます。

- **zip が見つからない**　zip コマンドを用意してビルドし直します。
- **起動できない**　4317番を使用中のプロセスを確認します。別ポートに切り替えると以前の保存先と分かれます。
- **白紙の一覧**　[保存先を照合](/reopen/)してから編集します。

[ビルド定義](https://github.com/afterrainworks/screen-spec/blob/main/next/npm/build.mjs)と[起動オプション](https://github.com/afterrainworks/screen-spec/blob/main/next/npm/bin/web.mjs)で手順を追えます。

---

最終確認　2026年12月30日　·　[Web編集版の仕様](https://github.com/afterrainworks/screen-spec/blob/main/next/npm/README.md)
