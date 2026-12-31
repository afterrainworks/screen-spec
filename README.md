# Screen Spec

画面詳細設計書の作成・管理・レビューを効率化するツールです。

画面仕様を構造化データとして管理し、設計・実装・テスト間の整合性を高めます。

画面項目、イベント、入力検証、APIとの対応、設計レビューや引渡しに必要な情報をWeb画面で管理する。独自言語の習得を前提にせず、設計者・レビュアー・実装担当が同じ画面仕様を参照できることを目指す。

## はじめる

現在はローカル先行版。共同利用・機密データ利用は検収完了まで対象外。

公開済みの先行版を利用する場合は、対象プロジェクトで Node.js 22.13 以上を用意して実行する。

```sh
npm install --save-dev --save-exact @afterrainworks/screen-spec@next
npx screen-spec-web
```

http://127.0.0.1:4317/ を開き、「画面を作成」から開始する。公開状況は [#381](https://github.com/afterrainworks/screen-spec/issues/381) を確認する。未公開なら [ソースからの起動手順](handbook/src/content/docs/setup.md) を使う。

ローカル版はブラウザ内に保存する。同じプロジェクト名・ポート・ブラウザプロファイルで再開し、サイトデータを消さないこと。詳細は [利用・保存上の注意](next/npm/README.md) を参照。

## 利用ガイド

- [最初の画面を作る](handbook/src/content/docs/index.md)
- [保存した画面を探す](handbook/src/content/docs/reopen.md)
- [変更をレビューする](handbook/src/content/docs/review.md)
- [承認版を引き継ぐ](handbook/src/content/docs/handover.md)

共同編集の限定試行には [N29.1 導入キット](next/n29/README.md) と [検収手順](next/ACCEPTANCE.md) を参照する。ループバック限定・非機密データ用で、公開npm版とは保存先が独立する。クラウド版は限定検証中。ローカル版の機能と共同利用の検収状況を混同しない。

## 開発

- `next/npm/` — ローカルWeb編集版と npm 配布
- `next/` — 共同版の検証・導入キット
- `next/storage/` — 保存処理の照合・復旧テスト
- `handbook/` — 利用ガイド
- [公開手順](next/RELEASE.md)
- [ロードマップ](ROADMAP.md)・[GitHub Issues](https://github.com/afterrainworks/screen-spec/issues)

開発・検証には Node.js 24.24.0、npm と zip を用意する。

```sh
(cd next/npm && bash verify-pack.sh)
(cd next/storage && npm ci --ignore-scripts --no-audit --no-fund && npm test)
(cd handbook && pnpm install --frozen-lockfile --ignore-scripts && pnpm build && pnpm test)
```

以前の研究・実装は[凍結した履歴](https://github.com/afterrainworks/screen-spec/tree/archive/legacy-dsl-2027-01-01)に保存している。現在の導入・開発対象ではない。
