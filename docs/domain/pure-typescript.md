# TypeScript の純粋関数を生成する

React などで既に状態を持つ画面から、DSL の判定を同期的に呼べる。ビルド時に Rust コンパイラの IR を使い、生成したモジュールは ES2022 だけで動く。操作や要求の実行、下書きの保持や差分管理も必要なら [Runtime](typescript-runtime.md) を使う。

## CLI

リポジトリ直下で依存を導入後、次の手順で [割引率](../../examples/pure/discount.screen) とお知らせ編集のモジュールを作れる。生成に失敗しても手元のファイルを消さないよう、一時ファイルから移す。

```sh
pnpm run build:cli
cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline
export SCREEN_SPEC_COMPILER="$PWD/crates/screen-model/target/debug/screen-check"
cli=packages/cli/dist/index.js
node "$cli" pure examples/pure/discount.screen --array discounts > discount.tmp && mv discount.tmp discount.ts
node "$cli" pure examples/pure/discount.screen --array discounts --check discount.ts
node "$cli" pure examples/pages/notifications/edit.screen --contracts examples/pages/notifications/contracts.tsv --rules > notice.tmp && mv notice.tmp notice.ts
```

CI では同じ引数に `--check ファイル名` を足す。生成結果を改行も含めて比較し、不一致や読み込み失敗は終了コード 1。ファイルは変更しない。引数不正は 2。生成ファイルは整形や手編集の対象から外す。

```ts
import { evaluate as discount } from "./discount.js";
import { evaluate as notice } from "./notice.js";

discount({ active: true, base: 20, special: 0 }); // editable は true、derived.rate は 0
discount({ active: true, base: 10 }); // editable は false、derived.rate は 10
notice({ subject: "更新", content: "本文", destination: "web", timing: "scheduled", date: "" }).ready; // false
```

## Core と生成物の契約

`@screen-spec/core` の `generatePureModule(ir, { array: "discounts" })` または `generatePureModule(ir, { rules: true })` は同じ TypeScript 文字列を返す。入力はコンパイラの出力。対象外の画面部分は検査しない。生成物は readonly の `Input` と `Output`、および `evaluate(input: Input): Output` を公開する。入力値が不正なら TypeError。余分なプロパティは読まない。

- `--array 名前` は array-v1 または composition-v1 の指定配列を1行単位で扱う。入力はキーを除く列。percent は 0〜100 の整数で、未指定の下書きはプロパティを省略する。明示した undefined や null は拒否するため、exactOptionalPropertyTypes を推奨する。出力の editable はフラグ・数値の超過条件の論理積、derived は alias、fallback、select の結果。コンパイラの中間列も含むため、アプリは DSL で命名した列を参照する。編集不可でも導出値は計算する。
- `--rules` は screen v1 または composition-v1 内の画面の名前付き真偽ルールをすべて返す。入力は参照された bool、string、int、money と、状態参照がある場合の `$state`（状態名のリテラル共用体）。整数は安全な整数、文字列長は JS の UTF-16 単位。ルール参照、否定、論理積・和、同型の等価比較、整数の大小と両端を含む範囲に対応する。
- 未知の参照、型不一致、循環、対象の欠落・重複、未対応の式は生成エラー。オプショナルなモデル、コレクションの量化、通信中の状態やアクションの実行条件全体は扱わない。たとえば ready だけでは保存先 ID や権限まで判断できない。

## 検証

`pnpm test` は生成したモジュールを TypeScript で検査して実行する。週別表は標準値 101 通り × 下書き 102 通り × 期間内外 × 編集条件 2 種類で Runtime と独立期待値を比較する。お知らせ編集では予約日時の表示と、更新先 ID を固定した保存可否を Runtime と比較する。ユーザー編集で状態参照、割引率で別名の列と境界を確認する。
