# Web管理画面・非同期登録の導入

## 構成
Cloudflare Accessで認証した編集者 → Worker → SQLite-backed Durable Objectの永続受付 → Alarm → GitHub Actions Notice operation → claim / prepare / finish。登録受付202で離脱可能。Actionの入力はUUIDだけ。操作内容・対象部分の復旧ジャーナルはDO内に保存する。履歴は本人の最近100件。初期はタイトル・期限等の既存本文編集は未対応、掲載先変更と削除・新規登録を対象とする。

## 設定（本番公開は未実施）
1. Node.js 22以上で npm test と npm run web:build を実行。npx wrangler deploy --dry-run --config ops/web/wrangler.jsonc でbundle検証。
2. Cloudflare Accessのアプリを作成し、対象workers.dev URLにアクセス制限。ACCESS_AUDを設定し、EDITOR_EMAILSをSecretとして登録。issuerは既存jigjpwikiチームを暫定採用。公開前に正しい組織・認証先を確認する。
3. Cloudflare Worker secrets: WIKI_PASSWORD、GITHUB_TOKEN（対象notice-managerのみ Actions read/write + Metadata readのfine-grained PAT）、SYNC_TOKEN（32文字以上の独立ランダム値）。秘密値をチャット・Gitに記載しない。GitHub側のWIKI_PASSWORDは設定済み。
4. GitHub Actions secret NOTICE_SYNC_TOKEN に同じSYNC_TOKEN、variable NOTICE_MANAGER_URL にWorkerのHTTPS origin（末尾スラッシュなし）を登録。
5. 初期デプロイはSUBMISSIONS_ENABLED=false、WIKI_WRITE_ENABLED=false。Cloudflare Access JWT検証と一覧取得を確認。内部APIは専用トークンを要求するため、Accessを適切に設定し、/internal/*をActionから到達可能にする（アプリ全体を公開にしない）。
6. SUBMISSIONS_ENABLED=true、両側のWIKI_WRITE_ENABLED=false で検証モード。1件登録、受付202、ブラウザ離脱、Actions起動・validated、再訪履歴、連打・競合・通信障害を試験する。このモードはWikiに反映しない。
7. 実Wikiのテンプレート・表示、差分・競合・復旧、Access設定、無料枠の確認後、別途運用承認を得てWorkerとActions variableのWIKI_WRITE_ENABLED=trueを設定。変更前から検証モードで受付済みの依頼は検証モードのまま。日次処理は読み取り専用を維持。

## 安全性・制限
- 受付済み操作は1件ずつ処理。最大待機50件。dispatch応答不明は監視Alarmにより最大3試行。claim後は自動再実行しない。GitHub concurrencyは日次読み取りとも共有。
- prepared後の不明結果では後続writerを停止する。管理者向け復旧UIはまだない。DOのデータを無断削除せず、対象ジャーナルと最新Wikiを照合する復旧手順を実装・検証してから書込有効化する。
- 既存対象の指紋一致、差分以外のセクション保持、再GET、PUT一回、再GETの完全一致を要求する。WIKIWIKIによる新規アンカー付与をまだ許容していないため、正常なPUTでもwrite_unverifiedとなり得る。本番書込はこの検証改善後に有効化する。
- Wiki APIの条件付きPUTが未確認で、人間の直接編集との最終的な競合を完全には排除できない。
- Cloudflare Access、Workers/DO本番での動作、無料枠、内部API到達、Alarmの実ストレージ保証は未検証。現在はデプロイ用コードのみ。本番書込の設定を変更していない。
