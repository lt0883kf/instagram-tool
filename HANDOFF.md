# Willgram 引き継ぎ書（2026-06-09時点）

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

### X (Twitter)（今セッションで新規追加・コミット 4ffdc3a）
- **完全独立**: `public/x.html`（新規）+ X用API + X用DB3テーブル。既存IGは無変更
- SNS切替: index.htmlのロゴ横プルダウン → x.html へリンク（レビューモードでは非表示）
- 10機能すべて実装・**コスト0**:
  初期設定 / プロフィール改善 / 投稿生成 / リプ生成 / 引用ポスト / 投稿アイデア /
  スレッド作成 / 投稿スケジュール / インサイト改善 / 競合分析
- 投稿 = **Web Intent方式**（`https://twitter.com/intent/tweet?text=...` を別タブで開く）
  → X API不要・コスト0・凍結リスクゼロ・スケール無制限。これで確定済み
- インサイト = **更新ボタン式**（`X_INSIGHTS_MOCK_MODE=true` でモック）。
  本番化はRapidAPIのTwitterスクレイパーで views(表示回数)を取得（views は公開なので取れる）
- 生成系はすべて既存 `/api/claude`(Gemini) を流用

#### X用 DBテーブル（db.js）
- `x_profiles`（Xアカウント戦略）/ `x_posts`（生成・予約・スレッド）/ `x_insights`（views等キャッシュ）

#### X用 API（server.js、`/api/profile`保存の直後に追加）
- `/api/x/profile` GET/PUT
- `/api/x/posts` GET/POST/PUT/DELETE + `/:id/mark-posted`（手動ステータス）
- `/api/x/insights/refresh` POST（更新ボタン） + `/api/x/insights` GET
- `X_INSIGHTS_MOCK_MODE = true` / `fetchXTweetStats()`（RapidAPI想定の実装あり・要 X_SCRAPER_HOST）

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
- インサイト本番化: `.env` に `X_SCRAPER_HOST`（RapidAPIのTwitterスクレイパーのホスト）設定
  + `server.js` の `X_INSIGHTS_MOCK_MODE = false`
  → views/likes/RT が実データに。views取得込みで「自分のインプ」表示可能
  → 更新ボタン式なので無料枠で数百ユーザーまで運用可（試算済み）
- 各生成プロンプトの精度調整（必要なら）

### コスト早見表（X）
- 生成・投稿: $0（Gemini + Web Intent）
- 読み取り(views/competitor): RapidAPI 月$0〜30（少人数は無料枠）
- X公式API($200/月〜)は使わない方針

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

---

## 5. アーカイブ済み（参照のみ・本番では無効）
- `archive/phase3/`: パスワードリセット / 料金プラン / Google OAuth（UI導線を外した）
- server.js内に該当エンドポイントは残存（環境変数未設定で実質無効）

---

## 6. 直近のコミット履歴（新しい順）
```
4ffdc3a feat: X (Twitter) 機能を追加（Instagram審査に影響しない独立実装）
defd497 fix: レビューモードは force_reauth を外す
a170310 feat: レビューモード時はInstagram OAuth画面にhl=enを付与
a014d62 fix: Meta revoke を複数パターン試行
b33858d feat: Meta側権限の強制取り消しエンドポイント追加
26a8977 docs: ユーザーガイドにCanva/CapCut追加
4cf1dd2 feat: 複数Instagramアカウント対応
```

---

## 7. 次セッション冒頭でやること
1. このファイルと `design-mockups/TODO-after-meta-review.md` を読む
2. ユーザーに「Meta審査どうなった？」を確認（通った/却下/まだ）
3. それに応じて分岐（§2参照）。審査と無関係の作業（Xの調整等）はいつでも可
4. 作業前に `git log --oneline -3` で最新状態確認。コミットしたら必ず push
