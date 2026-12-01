# WIKIWIKI 接続・読み取り専用仕様

## 実装

既存 stream-videos-restapi の実績ある認証方式（POST /auth の password、返却 token、Bearer GET /page/{encoded name}、source）に準拠。接続先 https://api.wikiwiki.jp/jigjp とページ FrontPage/重要なお知らせ/マスター は固定。任意URL・任意ページ取得・PUT・DELETE は実装しない。

ローカルNodeサーバーが認証を担当し、ブラウザは同一オリジン GET /api/wiki/master を呼ぶ。秘密値・token・上流のエラー本文を返さない。localhostのみ待受、Host/Origin検証、CORSなし、no-store。インターネット向け公開用ではない。将来のCloudflare公開時には別途アクセス認証を実装する。

同時取得をまとめ、成功時30秒キャッシュ（取得時刻とキャッシュ状態を明示）、上流リクエスト間隔1.5秒、15秒タイムアウト、429はRetry-Afterまたは最低30秒の停止。GET 401のみ1回再認証。Wikiパスワードは書込権限を持つ場合があるが、この実装には書込処理が存在しない。

## ローカル設定

Node.js 22以上でリポジトリをcloneまたはpull。 .env.example を .env にコピーし、WIKI_PASSWORD を編集する。既存 stream-videos-restapi に設定した値と同じWiki API認証用パスワード（GitHub Secretsから値を読み戻すことはできない）。.env はgitignore済み。

    npm run wiki:check
    npm run dev

ブラウザ http://127.0.0.1:4173 で自動取得。再取得ボタン、取得元・時刻、失敗メッセージ、ファイル読込の代替手段あり。失敗時は既に表示中のスナップショットを最新と偽らない。

## GitHub Actionsの本番読取確認

1. https://github.com/jigjpwiki/notice-manager/settings/secrets/actions を開く。
2. New repository secret で WIKI_PASSWORD を登録（既存リポジトリから自動継承されない）。
3. Actions → Wiki connection check (read only) → Run workflow → main。
4. connected:true、notice件数、構造要確認件数を確認。公開ログは集計のみ。ソースのArtifactなし。

手動起動専用。定期実行やWiki更新は行わない。通常CIはモックのみで認証情報不要。接続確認成功後もローカル .env または将来のCloudflare Secrets の設定が別途必要。

## 未確定・次段階

2026-12-01 13:59 JSTのGitHub Actionsによる実接続は成功済み（48セクション、33告知、要確認1、未知見出し0）。Wiki REST APIの仕様変更、接続制限、現行マスターの構造差、実画面の表示は実データで検証する。管理DB、期限確定UI、Cloudflare公開、認証、書込・削除処理は未実装。

## 本番読取検証結果

- [Actions run 46579662239](https://github.com/jigjpwiki/notice-manager/actions/runs/46579662239): success / connected:true。
- 認証・マスター取得・解析に成功。秘密値・ページ原文はログに出力していない。
- 書き込みなし。接続確認用Workflowは手動起動専用に戻した。
- Cloudflareデプロイと管理画面の本番認証は未実装。

## Cloudflare実行環境の接続診断

2026-12-01の初回公開編集版で network_error が画面に表示された。GitHub Actionsでは以前接続成功。Worker向けにglobalThis.fetchの呼出しを明示し、認証/ページ取得の失敗段階とHTTPステータス、限定的なエラー分類のみを返す。Secret、トークン、応答本文、例外の原文を公開しない。実際の原因・改善結果は再デプロイ後に確認する。

2026-12-01追記: Cloudflareの認証リクエストで redirect 分類が出たため、互換性設定に依存しない redirect: manual に変更。3xxは転送せず、HTTPステータスと転送先の分類（同一origin、wikiwiki.jp、その他）のみ返す。Locationやクエリは返さない。旧実装の例外分類だけでは実際の3xxか未対応のredirectモードかを区別できない。実環境の再確認が必要。
