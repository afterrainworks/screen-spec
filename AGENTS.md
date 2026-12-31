# Agent Working Agreement

Screen Spec は画面設計の構造化・標準化を支援する設計管理ツール。開発速度、実行性能、KISSを優先し、機能追加は承認を得てから行う。

## 開発と進捗

- 正本は構造化された画面仕様で、独自言語を前提にしない。新しい概念は [CONTEXT.md](CONTEXT.md) に記録する。
- 対象は next/npm、next/storage、handbook。配布・保存同期のパスを変更する場合は運用側と調整する。
- [Issues](https://github.com/afterrainworks/screen-spec/issues) と [Screen Spec Roadmap](https://github.com/users/itwillrain/projects/1) で進捗を管理し、独立ブランチで競合を避ける。
- 変更前に関連Issue・PRを確認する。本番データや本人限定サイトの公開範囲を変更しない。
- 実行性能・品質・セキュリティの重大なトレードオフは利用者に相談し、推測と実測を区別する。
- 振る舞いを変更する場合は回帰テストを先行し、既存の有効な検査を弱めない。検証できなかった範囲はPRに明記する。
- 保存処理の同期は既定の承認済み範囲に限定し、復旧試験を維持する。
- npm配布には検証済みアーカイブを使用し、先行版と共同検証版を混同しない。
- 変更に対応したテスト、ビルド、文書更新、CIを確認する。

## Commit policy

Conventional Commitsの3行形式とし、単一の論理的変更に限定する。

```text
type(scope): concise summary

変更の意図、理由、または利用者への効果を説明する本文。
```
