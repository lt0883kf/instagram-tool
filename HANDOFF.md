# Willgram 引き継ぎ書（2026-06-14時点）

次セッションはこのファイルを読めば文脈ゼロから再開できる。

---

## 0. プロジェクト概要

- **Willgram** = Instagram運用支援ツール（Node.js/Express + SQLite + Cloudinary + Gemini）
- 本番: `https://willgram2.com`（VPS: `/var/www/instagram-tool`、pm2 プロセス名 `instagram-tool`）
- GitHub: `lt0883kf/instagram-tool`（branch: main）
- ローカル: `/Users/yuyaoki/Desktop/instagram-tool/`
- ユーザーはMac・日本語。デプロイは手動（VPSで `git pull && pm2 restart instagram-tool --update-env`）
- **重要**: コミット後は必ず `git push` する（過去にpush忘れで「VPS反映されない」が発生）

### 主要ファイル
- `server.js`（~1700行）: Express。全API。巨大ファイル
- `db.js`: SQLiteスキーマ（起動時にCREATE/ALTER実行）
- `public/index.html`（~5300行）: Instagram用UI（フラットタブ）。巨大
- `public/x.html`（新規）: X(Twitter)用UI（ダークレール・A案デザイン）
- `public/admin.html`: 管理画面
- `public/login.html` / `guide.html` / `guide-en.html`

### 主要な環境変数（.env はVPS上のみ・git管理外）
- `GEMINI_API_KEY`（AI生成）
- `INSTAGRAM_APP_ID` / `INSTAGRAM_APP_SECRET` / `INSTAGRAM_REDIRECT_URI`
- `FB_APP_ID` / `FB_APP_SECRET` / `FB_REDIRECT_URI` / `FB_LOGIN_CONFIG_ID`（Facebook Login経由連携）
- `RAPIDAPI_KEY`（IG競合分析・既存）
- `REVIEW_EMAILS`（Meta審査用レビューモードのメアド、カンマ区切り）
- `CLOUDINARY_*` / `JWT_SECRET`
- 未設定: `X_SCRAPER_HOST`（X views取得時に追加予定）

---

## 1. いま何が動いているか（実装済み）

### Instagram（完成・本番稼働中）
- Phase 1: トークン自動更新 / 投稿リトライ / DBバックアップ / 管理画面 / エラーログ
- Phase 2: ハッシュタグセット / カレンダー / ファーストコメント / 画像比率 / 複数IGアカウント
- インサイト: **モック動作中**（`server.js` の `INSIGHTS_MOCK_MODE = true`）
- Facebook Login経由のIG連携（審査前のつなぎ・`/auth/facebook`）
- Meta審査用レビューモード（`?review=en` or `REVIEW_EMAILS`登録メアド）
  → 英語UI化・スコープ限定・OAuth英語化・force_reauth外し・X導線非表示
- 既存タブ: 初期設定/キャプション/画像内テキスト/マーケ相談/リール台本/競合分析/管理

### X (Twitter)（本番稼働中・2026-06-14に大幅強化）
- **完全独立**: `public/x.html` + X用API + X用DBテーブル。既存IGは無変更
- SNS切替: index.htmlのロゴ横プルダウン → x.html へリンク（レビューモードでは非表示）
- 10機能すべて実装:
  初期設定 / プロフィール改善 / 投稿生成 / リプ生成 / 引用ポスト / 投稿アイデア /
  スレッド作成 / 投稿スケジュール / インサイト改善 / 競合分析
- 投稿 = **Web Intent方式**（`https://twitter.com/intent/tweet?text=...` を別タブで開く）
  → X API不要・コスト0・凍結リスクゼロ・スケール無制限。これで確定済み
- 生成系はすべて既存 `/api/claude`(Gemini) を流用

#### 2026-06-14セッションで追加した大物（3つ）

**① 全生成タブをプロ向け構造化プロンプトに刷新（コミット 11dcc41）**
- 各タブが戦略コンサル/編集長レベルの長文プロンプトで生成し、構造化された結果をパースして表示
- **初期設定がキモ**: フォーム → AI壁打ちチャット（10ステップ）に変更。最終的に
  戦略JSONを出力し `x_profiles.strategy_json`（新カラム）に保存
- この `strategy_json` を **全タブが profileCtx() で自動注入** → 一貫した発信軸で生成
- 各タブの出力は `parseXxxOutput()` 関数で見出し（【投稿戦略】等）と区切り線をパース。
  投稿案カードには「投稿生成タブへ送る」「Xで投稿」ボタンを付与しタブ間連携
- パース前提: AIに「区切り線=半角ハイフン12個」「見出し=【】」「マークダウン禁止」を指示

**② X OAuth 2.0 連携機能（コミット 1dc9308）**
- 左下「Xと連携」ボタン → OAuth 2.0 + PKCE → @handle/bio/avatar/followers を取得
- `x_accounts` テーブル（新規）にキャッシュ。プロフィール改善タブに「連携Xから取り込む」
- **無料tier維持の設計**: `users/me` は連携時1回＋明示更新時のみ。DBキャッシュで使い回す
- 必要な .env: `X_CLIENT_ID` / `X_CLIENT_SECRET` / `X_REDIRECT_URI=https://willgram2.com/auth/x/callback`
- X Developerポータル: Pay Per Use の Production に「Willgram-X」アプリ作成済み
  （App ID 33065341 / Read権限 / Web App=機密クライアント / OAuth2.0キー取得済み）

**③ X インサイト本番化（コミット 486e682, cddeb4a）— ✅ 動作確認済み**
- RapidAPI **twitter-api45**（`twitter-api45.p.rapidapi.com`）採用。**Basic=Freeプラン**で月1000req
- 個別URL取得: `/tweet.php?id={id}` / タイムライン一括: `/timeline.php?screenname={handle}`
- **「📥 自分の最近の投稿を一括取得」ボタン**が主役（1リクエストで約20件のviews/likes/RT取得）
  → 純粋なRT（text が "RT @" 始まり）はスキップ。`pinned`+`timeline[]`から本人投稿のみ保存
- レスポンス構造の差異は `deepFindStat()` で吸収。`fetchXTweetStats` は views/view_count等を網羅
- 必要な .env（VPS設定済み）:
  `X_SCRAPER_HOST=twitter-api45.p.rapidapi.com` / `X_SCRAPER_PATH=/tweet.php?id={id}` /
  `X_INSIGHTS_MOCK_MODE=false`（RAPIDAPI_KEY はIGと共用）

#### X用 DBテーブル（db.js）
- `x_profiles`（戦略・`strategy_json`カラム追加） / `x_posts`（生成・予約・スレッド）
- `x_insights`（views等キャッシュ） / `x_accounts`（OAuth連携情報・新規）

#### X用 API（server.js）
- `/api/x/profile` GET/PUT（strategy_json対応）
- `/api/x/posts` GET/POST/PUT/DELETE + `/:id/mark-posted`
- `/api/x/insights/refresh` POST（個別URL） + `/api/x/insights` GET + `/insights/status` GET
- `/api/x/insights/refresh-mine` POST（連携アカウントから一括取得）
- `/auth/x` + `/auth/x/callback`（OAuth） / `/api/x/account` GET / `/auth/x` DELETE
- `/api/x/account/refresh` POST（プロフィール再取得・refreshXTokenIfNeeded で自動トークン更新）

#### ⚠️ 審査後に直すTODO（命名負債）
- `/api/claude` は名前がClaudeだが中身はGemini（generativelanguage / gemini-2.5-flash）。
  初期Claude実装→Gemini切替時にフロント全改修を避けて名前据え置き。
  → Meta審査が片付き次第 `/api/generate` 等にリネーム（旧 `/api/claude` はエイリアスで残し
  index.html / x.html の全呼び出しを順次移行）。現状コメントのみ追記済み（server.js）。

---

## 2. 最優先の保留事項（トリガー待ち）

### 🔴 Meta審査（結果待ち）
- 申請権限: `instagram_business_basic` / `instagram_business_content_publish`
- 過去2回却下（理由: ①英語UI ②スコープ表示 ③投稿の実証不足）→ 全部対策済みで再申請準備完了
- 審査用動画は録画済み（`Desktop/willgram_instagram_business_*.mp4`、実測タイムスタンプ確認済み）
- Submission Notes も作成済み（英語・TOTPシークレット渡す方式）
- 録画用IGアカウント: `meta_review_willgram`（言語English・2FA TOTP設定済み）
- レビュー用Willgramログイン: `review@willgram2.com`(`?review=en`)

**→ ユーザーが「審査通った」と言ったら、`design-mockups/TODO-after-meta-review.md` を見て着手:**
  1. `INSIGHTS_MOCK_MODE = true` → `false`（IGインサイト本番化・無料）
  2. IG競合分析の強化（RapidAPIで競合アカウントの全投稿分析）
  3. 追加審査の要否判断

**→ ユーザーが「また却下」と言ったら:** 却下理由を見て動画/Notes修正→再申請

---

## 3. 未決定・次にやる候補

### デザインリニューアル（保留中）
- `design-mockups/` に3案モック完成: A=Linear硬質 / B=Typefully静か / C=ビジュアル先行
- `willgram-A-linear-with-X.html` = A案＋X統合のモック（参考用）
- ユーザーの暫定評価: A案ベース。ただし**審査中は既存IG UIを大きく触らない方針**
- 現状のX(x.html)はA案デザインで作ってある。IG側は既存フラットタブのまま
- → 審査が片付いたらIG側もA案に寄せるか判断

### X機能の次ステップ
- ✅ インサイト本番化は完了（twitter-api45 / 動作確認済み）
- 各生成プロンプトの精度調整（実投稿で回して違和感あれば微調整）
- IG側もX同様の構造化プロンプト体系に揃える（審査が片付いてから）

### コスト早見表（X）— 現状すべて無料枠
- 生成・投稿: $0（Gemini + Web Intent）
- 読み取り: RapidAPI twitter-api45 **Basic=Free（月1000req）**
  → 一括取得は1回=1req。月1回更新なら1000ユーザーまで無料で持つ
  → 逼迫したら Pro $9/月（10万req）に上げる
- X OAuth連携: X API Free tier（users/me を連携時のみ。アプリ全体で月100reads）
- X公式API($200/月〜)は使わない方針（自動投稿しない＝Web Intentのため）

### RapidAPI使用APIまとめ（同一RAPIDAPI_KEYで両方使う）
- IG: `instagram-scraper-20251`（ハッシュタグ分析・既存）
- X: `twitter-api45`（インサイト・2026-06-14追加）

---

## 4. 重要な技術メモ・ハマりどころ

- `index.html`/`server.js` は巨大。Edit時は周辺をRead してから。古い記憶でなく実物を見る
- DBは起動時マイグレーション（`ALTER TABLE ... ADD COLUMN` を try/catch、`CREATE TABLE IF NOT EXISTS`）
- SQLite日時はUTC。フロントは `.replace(' ','T')+'Z'` でパースしてJST表示。
  scheduled_at はdatetime-local(JSTローカル文字列)なのでそのままnew Date()
- スケジューラは `Date.now() + 9h`（VPSがUTCのためJST明示）
- レビューモード: `REVIEW_EN`(フロント) / `isReviewEmail()`(サーバー)。`txt(ja,en)` で文言切替
- X views: 公式APIでは non_public 扱いで取れないが、画面公開されてるのでスクレイピングでは取れる
- Web Intent はコールバックを返さない → 「投稿したか」は手動申告（mark-posted）
- **X生成タブのパース**: AIが見出し【】や区切り線(ハイフン12個)を微妙に崩すと空表示になりうる。
  各 `parseXxxOutput()` は正規表現で見出し抽出。挙動が変なら生成プロンプトの出力形式指示を確認
- **strategy_json**: 初期設定で作る戦略JSONが全タブの土台。未設定でも動くが精度が落ちる
- **X OAuth トークン**: access_tokenは2時間で失効。refresh_token で自動更新（refreshXTokenIfNeeded）。
  `offline.access` スコープ必須（これが無いと refresh_token が来ない）
- **twitter-api45 のレスポンス**: 構造が月1回ペースで変わりうる。全ゼロで返ったら
  `pm2 logs` の `[X STATS] all-zero` や `[X TIMELINE]` ログを見て deepFindStat のキー追加で対応

---

## 5. アーカイブ済み（参照のみ・本番では無効）
- `archive/phase3/`: パスワードリセット / 料金プラン / Google OAuth（UI導線を外した）
- server.js内に該当エンドポイントは残存（環境変数未設定で実質無効）

---

## 6. 直近のコミット履歴（新しい順）
```
cddeb4a feat(X): 連携アカウントから自分の投稿を一括取得（インサイト効率化）
486e682 feat(X): インサイト本番化対応 - RapidAPI 接続の堅牢化＋動的バナー
1dc9308 feat(X): OAuth 2.0 連携機能を追加（無料tier維持の設計）
11dcc41 feat(X): 全生成タブをプロフェッショナル向け構造化プロンプトに刷新
8c5166c docs: セッション引き継ぎ書を追加（HANDOFF.md）
4ffdc3a feat: X (Twitter) 機能を追加（Instagram審査に影響しない独立実装）
defd497 fix: レビューモードは force_reauth を外す
```
※ 2026-06-14分（11dcc41〜cddeb4a）はすべてX側のみ。IGは無変更で審査に影響なし。

---

## 7. 次セッション冒頭でやること
1. このファイルと `design-mockups/TODO-after-meta-review.md` を読む
2. ユーザーに「Meta審査どうなった？」を確認（通った/却下/まだ）
   → 2026-06-14時点では「まだ待ち」
3. それに応じて分岐（§2参照）。審査と無関係の作業（Xの調整等）はいつでも可
4. 作業前に `git log --oneline -5` で最新状態確認。コミットしたら必ず push

### 審査待ち中にできるX側の作業候補
- 実投稿でプロンプト精度確認 → 違和感あれば各タブの生成プロンプト微調整
- X機能の細かいUX改善（ホーム画面に戦略サマリーや今日やることを表示 等）

### VPSデプロイ手順（再掲）
```
cd /var/www/instagram-tool && git pull && pm2 restart instagram-tool --update-env
```
コミット後は必ず `git push`（push忘れ厳禁）。.env変更時も pm2 restart 必須。
