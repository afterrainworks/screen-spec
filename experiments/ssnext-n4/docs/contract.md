# TR01｜独立した受入境界

前回の架空の顧客連絡先変更（kit/example/取引.md）から、S002申請→結果照会→再試行→S003承認を抽出する。S001検索と実サーバの排他処理は今回対象外。ブラウザの判断をモデル化した単発の純粋関数。JSのexport function decide(x)。欠損や不明な値は許可しない。

- 共通入力は op（submit、retry、approve）、authorized(boolean)、target・version（空でない文字列、対象と現在版）、expected（利用者が確認した版）、actor（本人）、status（draftまたはpending）。全識別子は前後空白なし、大小文字区別。追加入力は無視。権限なしはDENY、版違いはCONFLICT。入力契約違反はINVALIDまたはその他の拒否で可。結果は {code:string}、許可だけ下記の形。
- submit はdraftだけ。nameはtrim後 UTF-16で1〜上限、altは文字列、trimして空ならnull、非空なら空白なしで@前後に1文字以上、@は1個。未送信禁止。{code:"SUBMIT",body:{name,alt}} は予約開始を許す。成功時も承認までは本登録しない。
- retry はdraftだけ。今回は再申請の可否を返す。attempt と operation は今回の試行と操作のID。evidence配列の件数が1、要素がtarget,version,actor,attempt,operationの全てで一致、kindがsubmit、outcomeがfailed、confirmedがtrueの場合のみ{code:"RETRY"}（新規の予約開始可）。confirmedはx直下、他の照合値は要素とxの両方。今回の証跡なし・別試行・候補複数・不明はHOLD、確定成功doneはDONE（送らない）、確認なしはHOLD。r2ではさらにx直下のreviewedBy（別人の再確認者ID、認可確認済み前提）がactorと異なる有効なIDであることを要求。不足はHOLD。
- approve はpendingでapplicantが本人以外の有効なIDかつdiffCheckedがtrue、{code:"APPROVE"}。指定外の結果コードは上記3許可コード以外なら可。本人と申請者の比較は正規のID同士とする。
- r1氏名上限50、再確認者不要。r2上限32、再確認者必須。実装モジュールはexport function decide(x,revision=2)。1・2以外は拒否。ESM。実在個人情報は扱わない。
