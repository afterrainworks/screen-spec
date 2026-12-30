---
title: 旧DSLを保守する
description: 既存の .screen ファイルを扱う開発者向けです。Web編集版と旧DSLでは起動するツールも保存先も異なります。
---

## ファイルから始める

1. [旧DSLの入門](https://github.com/afterrainworks/screen-spec/blob/main/docs/domain/quickstart.md)で対象のNode.jsとpnpmを確認します。
2. [エディタの設定](https://github.com/afterrainworks/screen-spec/blob/main/packages/vscode/README.md)に従い、対象ファイルから定義へ移動できるか試します。
3. [評価規則](https://github.com/afterrainworks/screen-spec/blob/main/docs/domain/evaluation.md)で入力と期待結果を照合します。

## 検証結果を引き渡す

判定不能は合格に含めず、探索範囲と未確認の条件を記録します。分岐網羅率は仕様上の分岐を調べた割合です。実装テストの結果は別途確認します。

ブラウザに入力した画面を探す場合は[Web編集版の保存先](/reopen/)へ戻ります。

---

最終確認　2026年12月30日　·　[Web編集版の仕様](https://github.com/afterrainworks/screen-spec/blob/main/next/npm/README.md)
