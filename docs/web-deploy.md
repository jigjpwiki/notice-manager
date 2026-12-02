# Web管理画面・非同期登録の導入

## 構成
ログイン不要のWiki編集者 → Worker → SQLite-backed Durable Objectの永続受付 → Alarm → GitHub Actions Notice operation → claim / prepare / finish。登録受付202で離脱可能。Actionの入力はUUIDだけ。操作内容・対象部分の復旧ジャーナルはDO内に保存する。履歴は同じブラウザの匿名セッションの最近100件。初期はタイトル・期限等の既存本文編集は未対応、掲載先変更と削除・新規登録を対象とする。

## 設定（初回デプロイ成功、公開編集への変更）
1. Node.js 22以上で npm test と npm run web:build を実行。npx wrangler deploy --dry-run --config ops/web/wrangler.jsonc でbundle検証。
2. Cloudflare Accessは設定しない。閲覧は公開。登録受付のボット対策としてTurnstileのManagedウィジェットを作成し、ホスト名 jigwiki-notice-manager.jigjpwiki.workers.dev を登録する。TURNSTILE_SITE_KEYとTURNSTILE_SECRET_KEYをWorkerのランタイム変数・Secretに設定。
3. Cloudflare Worker secrets: WIKI_PASSWORD、GITHUB_TOKEN（対象notice-managerのみ Actions read/write + Metadata readのfine-grained PAT）、SYNC_TOKEN（32文字以上の独立ランダム値）。秘密値をチャット・Gitに記載しない。GitHub側のWIKI_PASSWORDは設定済み。
4. GitHub Actions secret NOTICE_SYNC_TOKEN に同じSYNC_TOKEN、variable NOTICE_MANAGER_URL にWorkerのHTTPS origin（末尾スラッシュなし）を登録。
5. SUBMISSIONS_ENABLEDとWIKI_WRITE_ENABLEDは未設定またはfalseのまま、ログイン不要の一覧取得を確認。内部APIは専用トークン必須。keep_vars=trueでDashboardのランタイム変数を再デプロイ時に保持する。Preview URLは無効。
6. SUBMISSIONS_ENABLED=true、両側のWIKI_WRITE_ENABLED=false で検証モード。1件登録、受付202、ブラウザ離脱、Actions起動・validated、再訪履歴、連打・競合・通信障害を試験する。このモードはWikiに反映しない。
7. 実Wikiのテンプレート・表示、差分・競合・復旧、荒らし対策、無料枠の確認後、別途運用承認を得てWorkerとActions variableのWIKI_WRITE_ENABLED=trueを設定。変更前から検証モードで受付済みの依頼は検証モードのまま。日次処理は読み取り専用を維持。

## 安全性・制限
- 受付済み操作は1件ずつ処理。最大待機50件。dispatch応答不明は監視Alarmにより最大3試行。claim後は自動再実行しない。GitHub concurrencyは日次読み取りとも共有。
- prepared後の不明結果では後続writerを停止する。管理者向け復旧UIはまだない。DOのデータを無断削除せず、対象ジャーナルと最新Wikiを照合する復旧手順を実装・検証してから書込有効化する。
- 既存対象の指紋一致、差分以外のセクション保持、再GET、PUT一回、再GETの完全一致を要求する。WIKIWIKIによる新規アンカー付与をまだ許容していないため、正常なPUTでもwrite_unverifiedとなり得る。本番書込はこの検証改善後に有効化する。
- Wiki APIの条件付きPUTが未確認で、人間の直接編集との最終的な競合を完全には排除できない。
- 初回Workerデプロイは成功済み。匿名編集版の実環境検証、Turnstile、Workers/DO受付・Alarmの保証、無料枠、内部API到達は未検証。本番書込の設定を変更していない。

## 公開編集の保護

- ログイン、メール登録、編集者の許可リストを要求しない。匿名セッションcookieは操作履歴と受付確認のみの識別子であり、編集権限を制限しない。
- Turnstileのサイト側/サーバー側検証は受付時に必須。通常は自動判定、必要に応じて確認操作。Siteverifyのhostname/actionも検証。
- 暫定で1日あたりネットワーク単位10件、全体50件、待機50件。固定の更新対象、構造化入力、差分検証、秘密情報のサーバー保持は継続。IP原文は保存せず、日付とSecretでハッシュ化した制限用識別子だけ保持。
- 公開閲覧は共有DOの60秒キャッシュでWiki APIへのアクセスを集約。匿名履歴は同一ブラウザのcookieに限定し、ジャーナル・内部APIは公開しない。
- 本番書込前に復旧機能・荒らし対応、Turnstileの実環境検証が必要。設定のない場合は閲覧・プレビューのみ。

2026-12-01: 実環境のWiki読取成功後、匿名登録のTurnstile検証で失敗。Workersの残存する redirect:error をTurnstile SiteverifyとGitHub dispatchでmanualへ統一し、3xxは追従せず拒否。検証失敗時は固定分類だけ表示し、Secret・トークン・IP・応答本文はログに出さない。実環境での再検証が必要。

## テーブル中心UI（2026-12-01）
初回の実環境非同期登録は run 46593824949 で validated / dry-run を確認。画面は一覧を主とし、新規登録・差分・受付は単一dialog内で切替、履歴は別タブに分離。実行中の履歴は5秒間隔で更新。Wiki記法は詳細に格納し、表示用文字列だけ整形。入力・受付保証・書込制御は変更しない。本番書込みは未有効化。

## PERSON表示名（2026-12-01）
実マスターとMenuBarを読み取り専用で確認した run 46607330229 に基づき、現存英字PERSON 6種類をすべて個人ページ名へ対応付けた。過去の移行コード d268292f4b885aadbd820f269a57f81159459d60 の追加3別名も収録。所属別候補はMenuBarの86名（卒業・退学等を含む。現役判定ではない）と現在マスターの既知名を併用。未知の識別子は推測せず原文表示。既存ソース・指紋・参照設定は変更しない。新規入力のみ既知別名を正式ページ名に正規化する。PP/PSの個人ページ参照の対応状況は従来通り別途確認が必要。候補の固定データはWikiの名簿変更時に更新が必要。

## 2026-12-02 queue-blocked 復旧
新規見出しへの自動アンカー付与のみ許容し、本文や既存アンカーなど他の差分は拒否する。停止済み操作の復旧は最新マスターと保存ジャーナルを照合し、完全一致の反映済み・未反映、または新規登録の対象断片が一意に完全一致（新規アンカーのみ許容）した場合に限り受付を再開する。履歴・ジャーナルは保持し、元操作を再実行しない。判定不能時は停止を維持。内部POST /internal/recover はSYNC_TOKEN認証必須。通常の受付時も60秒間隔で安全な照合復旧を試みる。日次自動書込の設定は変更しない。

### 2026-12-02 設定値の型
CloudflareのText文字列 true とJSON真偽値 true の両方を厳密に許容する。false/未設定/その他は有効扱いしない。Worker・DOの受付、claim、prepare、日次チェックで統一。認証済み /internal/config-status で型・有効判定のみ取得し、秘密値や操作内容は返さない。既に検証モードで受付された操作は本番に昇格させない。

原因特定: claim時の `o.dryRun || ... || (o.automatic && ...)` は手動操作にautomaticがない場合undefinedになりJSONからdryRunが消失。runnerはdryRun!==falseで安全側の検証モードとなった。明示booleanで判定することで修正。日次OFFと手動ONの組み合わせを回帰テストに追加。

### 2026-12-02 書込照合の恒久対策
初回書込の全体照合を厳密なWIKIWIKI形式差（改行コード・終端改行・新規アンカー）に対応。新規登録は対象断片が完全一致し、前後の非対象ソースも一致する場合に限り挿入境界の改行差を許容する。PUTは1回のみ、GETを最大3回、レート制限等では打切り。元ソースや既存本文の差異は引き続き停止。診断では秘密値・本文を出力せず、判定・長さ・固定エラー分類のみ。認証済みの過去操作診断は既存ジャーナルのハッシュと現ソースで再現可能な場合のみ判定する。

実環境での再現確認 run 46870469944: 46869246174 の保存済みジャーナルから書込予定を再構築し、before/after両ハッシュが一致。予定24605文字、実ソース24628文字、末尾改行2→1。旧照合は失敗、新全体照合はverified-wiki-format、挿入境界検証も成功。診断Workflowは任意の実行IDを入力する手動起動専用に変更。新規の実Wiki書込は行っていない。

### 2026-12-02 46871881808 再発原因
本番WikiでPNカテゴリの「ぷろのゔぁ」が「ぷろの&#12436;ぁ」に変換されたことを確認（直接取得監査46873103448）。2見出しの各+7文字、アンカー各+12文字、末尾改行-1文字＝+37文字。テンプレートのカテゴリを最初から実Wikiと同じエンティティに変更し、旧ジャーナルの照合はBOX:PNの該当カテゴリ接頭辞のみ等価とする。PERSON/日時/本文の差異は許容しない。旧ジャーナルの復旧は既存の一意・完全な断片照合を利用し、PUT再送しない。

### 2026-12-03 障害46894767854
12/2 22:45の書込は成功したが、タイトル Sweet♡Canvas の♡が &#9825; に変換された。OPEN/CLOSEのfoldと同一本文計4箇所の+24、アンカー+24、末尾改行-1で+47文字。実Wiki取得・ジャーナル診断46929046177。特定文字の例外追加ではなく、タグ付き見出し直後のfoldと同一タイトル本文に限定し、平文の非ASCII可視文字の数値参照を同一Unicode文字に正規化。PERSON・日時・Wiki記法引数・本文の別行・ASCII構文文字・異なる文字の差は許容しない。タイトル編集時も数値参照を表示文字として扱う。旧操作の復旧は同じ照合を使用、PUT再実行なし。
