# N31 共同利用の検証

Node.js 24.24.0、npm 11、zip、OpenSSL、Docker Compose v2、Linuxの一般ユーザーを想定します。単一プロセスとローカルSQLite、1アカウント1案件。npmの個人版と保存先は独立しています。本番データを投入せず、専用ホストで評価してください。

## まず合成データで確認する

リポジトリ直下で実行します。4318番を空けてください。

```sh
npm ci --prefix next/npm --ignore-scripts
npm run build --prefix next/npm
npm ci --prefix next/n31 --ignore-scripts
bash next/n31/compose-test.sh
```

試験専用の証明書・IdP・データを一時領域に作ります。20設計者が180画面を更新し、読み取り・案件分離・失効を確認後、定期バックアップから別Composeプロジェクトに復元します。終了時に両環境を破棄します。test.yaml と mock.mjs は試験専用です。

## 組織の検証用IdPを接続する

上記の依存導入とビルド後、リポジトリ外の新しい保存先を用意します。秘密鍵や構成はコミットしません。

```sh
umask 077
export RUN_AS="$(id -u):$(id -g)" STATE="$HOME/screen-spec-trial"
mkdir "$STATE" && mkdir "$STATE/config" "$STATE/data" "$STATE/secret" "$STATE/backups"
node next/vault.mjs keygen "$STATE/secret/key"
```

STATE/config にサーバー証明書 cert.pem、秘密鍵 key.pem、次の team.json を置きます。URLは実際のHTTPSオリジンで置換してください。IdPに同じオリジンの /oidc/callback を登録し、Authorization Code、PKCE S256、client_secret_post、RS256、scope openid を利用します。TLSはアプリで終端します。コンテナの公開先はホストの127.0.0.1:4318限定です。専用ホストへのトンネル等でホスト名とポートを維持し、信頼済み証明書で接続します。

```json
{
  "database": "../data/fixture.sqlite",
  "tls": {"key":"key.pem","cert":"cert.pem"},
  "sessionMinutes": 30,
  "oidc":{"origin":"https://spec.example.org:4318","issuer":"https://id.example.org","clientId":"REPLACE","clientSecret":"REPLACE"},
  "users":[
    {"user":"a","sub":"REPLACE_A","role":"designer","project":"EC"},
    {"user":"b","sub":"REPLACE_B","role":"reviewer","project":"EC"},
    {"user":"c","sub":"REPLACE_C","role":"reader","project":"Other"}
  ]
}
```

issuer と sub で本人を特定します。メールやブラウザから渡された役割は使用しません。user は履歴の識別子のため再利用禁止です。designer は編集・提出、reviewer はレビュー、reader は読み取り。離任時は team.json に disabled を true として設定し、ファイルを同じディレクトリ内で一括置換します。変更は次のAPIで反映されます。IdP単独の失効は即時連動しません。ログアウトはこのアプリのみです。

```sh
cd next/n31
# 新規の空DBを作るときだけ実行。起動を確認してCtrl+Cで停止
docker compose run --rm --no-deps app node next/npm/bin/team.mjs config/team.json 4318 --init
docker compose up -d --wait
docker compose logs backup
```

## 保全と復元

起動直後と以降86400秒間隔でオンライン退避します。BACKUP_SECONDS は5〜604800秒。失敗はコンテナ終了とログで検知し、再起動します。出力先の空き容量、退避時刻、外部へのコピーと世代管理は運用側で監視してください。鍵はアプリにマウントしません。設定・鍵・暗号化済み .ssv は別々に保管します。ブラウザ上の未送信下書きは含みません。

別環境で同じビルドを用意し、RUN_AS と空の STATE を設定します。config と secret/key を安全に移送し、空の data と backups を作成して対象のアーカイブを backups/copy.ssv に配置します。鍵は所有者のみ読み書き可。新しいホストの証明書・origin・コールバックURIも照合してください。next/n31 で以下を実行します。

```sh
docker compose run --rm --no-deps backup node next/vault.mjs restore backups/copy.ssv secret/key data/fixture.sqlite
docker compose up -d --wait
```

既存DBの上書きは拒否します。件数、履歴、画像、権限を確認してから切り替えます。元の環境は停止して保存し、二重更新を避けます。DBの分離は案件単位の論理分離です。管理者やバックアップも分ける場合は環境を分けてください。

CI の restore ジョブでは別の GitHub ホストランナー上で空の保存先と試験用証明書を用意し、前ジョブの暗号化済み合成スナップショットを復元します。試験データだけを使い、アーティファクトの保持は1日です。使い捨ての試験鍵はジョブ出力で渡します。ジョブ出力は秘密保管庫ではないため、実データや運用鍵にはこの経路を使わないでください。
