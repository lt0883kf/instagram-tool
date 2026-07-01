# Willgram — プロジェクト設計書

このドキュメントは、別セッション（AI）がゼロから状況把握できるようにするための
**プロジェクト全体像・アーキテクチャ・設計判断**の要約です。

- **現在の作業状況・次に何をするか** → `HANDOFF.md`
- **Meta審査再申請の資料** → `design-mockups/META-REVIEW-SUBMISSION-NOTES.md`
- **本ファイル** → プロジェクトの静的な設計（構造・技術・判断根拠）

---

## 1. プロダクト概要

### Willgram とは
Instagram / X (旧Twitter) の運用支援SaaSツール。個人クリエイター〜中小企業向け。
AIで投稿を生成し、そのまま自分のアカウントに投稿・予約できるダッシュボード。

- **本番URL**: `https://willgram2.com`
- **GitHub**: `lt0883kf/instagram-tool`（branch: `main`）
- **ローカル**: `/Users/yuyaoki/Desktop/instagram-tool/`
- **本番サーバ**: VPS `/var/www/instagram-tool`（pm2 プロセス名 `instagram-tool`）
- **デプロイ**: 手動（VPSで `git pull && pm2 restart instagram-tool --update-env`）
- **オーナー**: yuyaoki（開発＆運用も本人）

### 対応SNS
- **Instagram**（`public/index.html`）: フル機能。Meta審査中で一部モック動作
- **X**（`public/x.html`）: 完全独立実装で本番稼働中

### コア価値
1. **AIで投稿を作る** — キャプション・カルーセル文・リール台本・投稿・スレッド・リプ
2. **そのまま投稿・予約する** — アプリを離れずに公開／時刻予約
3. **改善サイクルを回す** — インサイト分析→AI提案→次投稿

---

## 2. 現状のステータス（2026-06-22 時点）

### Instagram
- **本番稼働中**（連携済みユーザーは投稿・予約が動く）
- **Meta審査は却下3回目**。理由は毎回変化：
  1. 英語UI不足 → 対策済み
  2. スコープ表示・投稿実証不足 → 対策済み
  3. **今回**: 開発者ポリシー第1条6項「品質の高い製品」に抵触
     = 権限のユースケースが不明瞭 or 中核機能に不要と判断
- 対応: `design-mockups/META-REVIEW-SUBMISSION-NOTES.md` に集約
- インサイト機能: **モック動作中**（`server.js` の `INSIGHTS_MOCK_MODE = true`）。
  審査承認後に `false` へ切り替えで実データ化予定

### X
- **本番稼働中**、Meta審査の影響を受けない完全独立実装
- 全生成タブが構造化プロンプト＋相談モーダル対応
- インサイトは **RapidAPI (twitter-api45)** で本番化済み
- OAuth連携も実装済み（Free tier内）

---

## 3. 技術スタック

| レイヤ | 採用技術 |
|---|---|
| ランタイム | Node.js v18+ |
| バックエンド | Express（`server.js` 単一ファイル・約2100行） |
| DB | SQLite（`better-sqlite3`）。ファイル1個 `data.sqlite` |
| フロント | 素のHTML + JS（フレームワーク未使用）。`public/*.html` |
| 認証 | JWT（`jsonwebtoken`）＋ Cookie |
| 画像 | Cloudinary（アップロード先）＋ `sharp`（縮小） |
| スケジューラ | `node-cron`（VPS上のプロセス内で予約投稿を発火） |
| AI | **Google Gemini 2.5 Flash** ※後述 |
| 外部API | Meta Graph API / X API / RapidAPI |

### 依存パッケージ（`package.json`）
`express` `better-sqlite3` `jsonwebtoken` `bcrypt` `dotenv` `node-fetch` `multer`
`sharp` `cloudinary` `form-data` `node-cron`

### ⚠️ 命名負債（審査後に修正予定）
- **`/api/claude` エンドポイントは中身が Gemini**。初期にClaude APIで実装
  →Geminiに切替時、フロント全改修を避けて名前据え置き
- 動作は完全に Gemini（`generativelanguage.googleapis.com` / `gemini-2.5-flash`）
- Meta審査後に `/api/generate` 等にリネーム予定（旧名はエイリアスで残す）

---

## 4. ファイル構成

```
instagram-tool/
├── server.js                    # 全APIエンドポイント（2100行）
├── db.js                        # SQLiteスキーマ＋起動時マイグレーション（235行）
├── data.sqlite                  # DBファイル
├── package.json
├── .env                         # VPSにのみ本物あり。git管理外
│
├── public/
│   ├── index.html              # IG用フル機能UI（5464行・巨大）
│   ├── x.html                  # X用フル機能UI（2932行・巨大）
│   ├── login.html              # ログイン画面
│   ├── admin.html              # 管理画面（yuyaoki専用）
│   ├── guide.html / guide-en.html  # ユーザーガイド
│   ├── manual.html / privacy.html
│   ├── icon.svg / manifest.webmanifest / sw.js  # PWA
│   └── uploads/                # 画像アップロード先（Cloudinary移行前の名残）
│
├── design-mockups/
│   ├── META-REVIEW-SUBMISSION-NOTES.md   # ★審査再申請の資料
│   ├── TODO-after-meta-review.md         # 審査後にやるTODO
│   ├── README.md
│   ├── willgram-A-linear.html            # デザインリニューアル案A
│   ├── willgram-B-editor.html            #   〃                B
│   └── willgram-C-visual.html            #   〃                C
│
├── archive/phase3/              # ボツ機能のアーカイブ（パスリセット等）
├── backups/                     # DBバックアップ
├── logs/                        # ログ
│
├── HANDOFF.md                   # 引き継ぎ書（次に何をするか）
├── DESIGN.md                    # ★本ファイル
├── README.md                    # 簡易セットアップ
└── MANUAL.md                    # 操作マニュアル
```

---

## 5. データベーススキーマ

`db.js` に全定義。起動時に `CREATE TABLE IF NOT EXISTS` ＋ `ALTER TABLE` の
try/catch でマイグレーション。

### 認証・共通
| テーブル | 用途 |
|---|---|
| `users` | メール＋パスワード認証。プラン管理・active_ig_user_id 保持 |
| `user_profiles` | AI用のブランド設定（IG初期設定チャットの出力） |
| `password_reset_tokens` | パスワードリセット用（archive済み） |

### Instagram
| テーブル | 用途 |
|---|---|
| `instagram_accounts` | 連携アカウント（複数対応）。access_token・expires_at・connection_type（`instagram` or `facebook`）を保持 |
| `saved_captions` | 保存キャプション |
| `scheduled_posts` | 予約投稿。cronで時刻監視して発火 |
| `hashtag_sets` | ハッシュタグセット |
| `post_insights` | 投稿インサイトのキャッシュ |

### X (Twitter)
| テーブル | 用途 |
|---|---|
| `x_accounts` | X OAuth連携情報（handle / bio / avatar / access_token / refresh_token） |
| `x_profiles` | X初期設定の戦略JSON。`strategy_json` に全戦略を格納。全生成タブが参照 |
| `x_posts` | 生成投稿・予約・スレッド保存 |
| `x_insights` | RapidAPI から取得した views/likes/RT/replies/quotes/bookmarks のキャッシュ |

---

## 6. 認証フロー

### Willgramユーザー認証
- メール＋パスワード（bcrypt）→ JWTトークン→Cookieに保存
- `requireAuth` ミドルウェアが `req.user` を注入
- Google OAuth は実装済みだが導線を外している（archive扱い）

### Instagram連携（2方式）
- **Instagram Direct**（`connection_type='instagram'`）: `graph.instagram.com` を使う
- **Facebook Login 経由**（`connection_type='facebook'`）: `graph.facebook.com` +
  Page Access Token を使う。IGビジネスアカウント→FB Page 紐付けが前提
- どちらでも `igApiBase(igAccount)` ヘルパで API ホストを自動切替
- トークン自動更新（IG Direct のみ・FB経由の Page Token は無期限）

### X連携
- OAuth 2.0 + PKCE
- Free tier内で動くよう「連携時に users/me を1回だけ呼んでDBキャッシュ」設計
- `refreshXTokenIfNeeded()` で自動リフレッシュ

### レビューモード（Meta審査対応）
- `.env` の `REVIEW_EMAILS` に登録されたメアドは英語UI＋スコープ限定
- 現在: `review@willgram2.com`
- サーバ側 `isReviewEmail()` / フロント側 `REVIEW_EN` で分岐
- 通常ユーザーは `?review=en` URL パラメータでも切替可

---

## 7. 主要APIエンドポイント（71個）

`server.js` に全実装。抜粋：

### 認証
- `POST /auth/register` `POST /auth/login` `POST /auth/logout`
- `GET /auth/me` — 現在ログイン中のユーザー情報
- Google OAuth: `/auth/google` `/auth/google/callback`（archive）

### Instagram
- `GET /auth/instagram` `GET /auth/instagram/callback` — Instagram Direct OAuth
- `GET /auth/facebook` `GET /auth/facebook/callback` — FB Login経由OAuth
- `DELETE /auth/instagram/:igUserId` — 連携解除
- `POST /auth/instagram/:igUserId/force-revoke` — Meta側の権限強制取消
- `PATCH /api/me/active-ig` — 複数連携のうちアクティブ切替
- `GET /api/instagram/profile` — 連携アカウントのプロフィール（basic用途可視化）
- `GET /api/instagram/media` — 最近の投稿一覧（basic用途可視化）
- `POST /api/publish-direct` — キャプションタブから直接投稿
- `POST /api/posts` `PUT` `DELETE` `GET` — 予約投稿CRUD
- `POST /api/posts/:id/publish` — スケジューラから発火
- `PATCH /api/posts/:id/retry` — リトライ

### AI生成
- `POST /api/claude` — **中身は Gemini**。全AI生成の入口（IG・X共通）

### X
- `GET /auth/x` `GET /auth/x/callback` — X OAuth 2.0（PKCE）
- `GET /api/x/account` `DELETE /auth/x` — 連携状態・解除
- `POST /api/x/account/refresh` — プロフィール再取得
- `GET/PUT /api/x/profile` — 戦略JSON（strategy_json）
- `GET/POST/PUT/DELETE /api/x/posts` — 生成投稿の保存
- `POST /api/x/insights/refresh` — 個別URLからインサイト取得
- `POST /api/x/insights/refresh-mine` — 連携アカウントから一括取得
- `GET /api/x/insights` `GET /api/x/insights/status` — 一覧・モード状態

### その他
- `GET /api/captions` — 保存キャプション
- `GET/POST/PUT/DELETE /api/hashtag-sets` — ハッシュタグセット
- `GET /api/hashtag` — ハッシュタグ分析（RapidAPI `instagram-scraper-20251`）
- `POST /api/upload` — 画像アップロード（Cloudinary）
- 管理系: `/api/admin/*`（yuyaoki専用）

---

## 8. 機能一覧

### Instagram 側（`public/index.html`・タブ構造）
| タブ | 機能 |
|---|---|
| 初期設定 | AIと壁打ちでブランド戦略を設計→`user_profiles` に保存 |
| キャプション | AIキャプション生成→直接投稿 or 予約 |
| 画像内テキスト | Canvaで使う画像内テキストのAI生成 |
| 文章生成 | 長文キャプション・カルーセル本文の生成 |
| マーケ相談 | 汎用マーケティング相談チャット |
| リール台本 | リール動画の台本AI生成 |
| 競合分析 | ハッシュタグ検索（RapidAPI）＋ AI分析 |
| 管理 | 予約投稿一覧・投稿履歴・インサイト（モック） |

### X 側（`public/x.html`・左レール構造）
| タブ | 機能 |
|---|---|
| ホーム | 直近予約8件を表示 |
| 投稿生成 | AI投稿文生成＋別案3案＋戦略／改善／注意点 |
| スレッド作成 | 5〜8投稿の連投スレッドを構造化生成 |
| リプ生成 | 相手投稿を貼付→5案＋戦略 |
| 引用ポスト生成 | 引用元を貼付→5案＋言い換え3種＋戦略 |
| 投稿アイデア | 5案＋方針＋最優先案＋週間バランス。モード自動判定 |
| 投稿スケジュール | AIスケジューラー＋予約一覧（リマインダー方式） |
| インサイト改善 | URL/一括取得（RapidAPI）＋ AI改善分析 |
| 競合分析 | 競合投稿貼付→ AI分析＋自社案 |
| 初期設定 | AIと10ステップ壁打ち→戦略JSON生成 |
| プロフィール改善 | 名前/bio/固定ポスト/ヘッダー設計 |

**共通機能（X側）**:
- 全生成タブに「💬 この案について相談する」→ 中央モーダルでチャット
- AIが `［案］〜［/案］` で囲んだ本文はカード表示＋「コピー」「本文欄に反映」
- 各生成タブが `xProfile.strategy_json` を自動注入（初期設定の戦略が全タブに反映）

---

## 9. AIプロンプト設計（Xタブ）

### 共通パターン
1. 各タブに `X_XXX_SYSTEM` 定数として長文プロンプトを埋め込み
2. `xProfile.strategy_json` を `profileCtx()` で文脈に自動注入
3. 出力は「区切り線＝ハイフン12個」「見出し＝【】」で構造化
4. フロントの `parseXxxOutput()` が正規表現で見出し抽出→ 各要素をカード表示

### 各タブのシステムプロンプト位置
`X_POST_SYSTEM` `X_THREAD_SYSTEM` `X_REPLY_SYSTEM` `X_QUOTE_SYSTEM`
`X_IDEA_SYSTEM` `X_SCHEDULE_SYSTEM` `X_INSIGHT_SYSTEM` `X_RIVAL_SYSTEM`
`X_BIO_SYSTEM` `X_SETUP_SYSTEM`

すべて `public/x.html` の `<script>` 内。

### 投稿アイデアの「投稿モード自動判定」（X_IDEA_SYSTEM）
- **事業・専門性モード** / **人間味・日常モード** / **価値観・本音モード** /
  **完全指定テーマ優先モード** を自動判定
- 日常投稿に「AI」「副業」等の専門ワードを混ぜないよう明示的に禁止

---

## 10. 外部API・コスト

### AI（Gemini）
- **Google Gemini 2.5 Flash** — 全AI生成
- `.env`: `GEMINI_API_KEY`
- コスト: 現状ほぼ無料枠内

### Instagram / Facebook
- **Meta Graph API v21.0** — 投稿・プロフィール・インサイト
- `.env`: `INSTAGRAM_APP_ID` `INSTAGRAM_APP_SECRET` `INSTAGRAM_REDIRECT_URI`
  `FB_APP_ID` `FB_APP_SECRET` `FB_REDIRECT_URI` `FB_LOGIN_CONFIG_ID`
- 申請中権限: `instagram_business_basic` / `instagram_business_content_publish`
- 承認済み: `public_profile`
- インサイト権限 (`instagram_manage_insights`) は未申請＝現状モック

### X (Twitter)
- **X API OAuth 2.0** — 認証のみ（Free tier: 月100 reads）
- `.env`: `X_CLIENT_ID` `X_CLIENT_SECRET` `X_REDIRECT_URI`
- Free tier 維持のため `users/me` は連携時1回＋明示更新時のみ
- 投稿は **Web Intent方式**（`twitter.com/intent/tweet?text=...`）＝X APIコスト0
- インサイトは RapidAPI に逃がしている

### RapidAPI（外部スクレイパー）
同一 `RAPIDAPI_KEY` で2API使用：
| API | ホスト | 用途 | プラン |
|---|---|---|---|
| `instagram-scraper-20251` | 同名 | IGハッシュタグ分析 | Free |
| `twitter-api45` | 同名 | X インサイト（tweet.php + timeline.php） | Basic Free（月1000req・Hard Limit） |

### Cloudinary
画像アップロード先。`.env`: `CLOUDINARY_*`

### コスト早見表（Willgramの規模）
- 現状: ほぼ月$0（全部Free tier内）
- 100ユーザー超え: RapidAPI Basic ($10〜)
- 数千ユーザー: RapidAPI Pro ($9〜) + Meta Insights権限申請
- X 自動投稿は**やらない**方針（Web Intent＝コスト0＋凍結リスク0）

---

## 11. 重要な設計判断（過去に議論して決まったもの）

### 「Xは投稿しない」設計
- X API での自動投稿は Basic Plan $100+/月 で高い
- **Web Intent方式**（`intent/tweet?text=...` を別タブで開く→ユーザーが手動でポスト）
  でコスト0＋凍結リスク0＋スケール無制限
- 手動なので「投稿したか」はユーザーが `mark-posted` で申告
- Chrome拡張やPlaywrightでの自動化は ToS 違反リスクが高く採用せず

### 「IGとXは完全分離」
- Meta審査の影響を X 側に及ぼさないため、`x.html` は `index.html` と独立
- 共有: `/api/claude`（AI生成）と RapidAPI キーのみ
- ロゴ横のプルダウンで切替（レビューモード時は非表示）

### 「XのUIはA案（Linear硬質）」
- `design-mockups/` にIG向け3案あり（A/B/C）
- X は A案で実装。IG は既存フラットタブのまま（審査中は触らない方針）
- 審査後にIG側もA案に寄せるか判断

### 「初期設定の戦略JSONを全タブに注入」
- X の初期設定タブが 10ステップ壁打ちで戦略JSONを出力
- `x_profiles.strategy_json` に保存 → 全生成タブで `profileCtx()` が読み出し
- 一貫した発信軸で全AI生成が動く

### 「AI相談は中央モーダル」
- 当初インライン展開だったが、結果が長いと相談欄まで遠かった
- 全生成タブ共通のモーダル1個を使い回し（PC 640px幅・高さ70vh固定）
- AI回答内の `［案］〜［/案］` を本文カードに抽出→「コピー」「本文欄に反映」

---

## 12. ハマりどころ・技術メモ

### 巨大ファイルの Edit 注意
- `index.html`（5464行）、`x.html`（2932行）、`server.js`（2100行）は巨大
- Edit時は必ず周辺を Read してから。**古い記憶で書かず実物を見る**

### SQLite日時
- 全部UTC。フロントは `.replace(' ','T')+'Z'` でパース→JST表示
- scheduled_at はdatetime-local（JSTローカル文字列）なのでそのまま `new Date()`
- スケジューラは `Date.now() + 9h`（VPSがUTCのためJST明示）

### レビューモード
- サーバ側 `isReviewEmail()` / フロント側 `REVIEW_EN`
- `txt(ja, en)` で文言切替
- IG OAuth のスコープもレビューモードでは basic + content_publish の2つに絞る

### X関連
- **views**: 公式APIでは non_public 扱いで取れないが、公開画面なのでスクレイピングで取れる
- **Web Intent** はコールバックを返さない → 「投稿したか」は手動申告
- **OAuthトークン**: X の access_token は2時間で失効。`refresh_token` で自動更新
  （`offline.access` スコープ必須）
- **twitter-api45 レスポンス**: 構造が月1回ペースで変わりうる
  → 全ゼロで返ったら `pm2 logs` の `[X STATS] all-zero` を見て `deepFindStat` のキー追加

### アカウント切替時のバグ（対策済み）
- 別のXアカウント連携時に前のhandleがプレビューに残る問題があった
- OAuthコールバックで常に最新handleに上書き＋解除時にx_profiles.handleもクリア
- `fetch` に `cache:'no-store'` でブラウザキャッシュ対策

---

## 13. デプロイフロー

```bash
# ローカル：コミット
git add . && git commit -m "..." && git push

# VPS：反映（手動）
ssh <vps>
cd /var/www/instagram-tool
git pull
pm2 restart instagram-tool --update-env    # .env 変更時は --update-env 必須
pm2 logs instagram-tool --lines 30          # 動作確認
```

- **push忘れに要注意**（過去に「VPS反映されない」が発生）
- `.env` はVPSにのみ本物。git管理外
- コード変更で pm2 restart は不要な場合もある（Node は require cache 使うので通常は再起動必要）

---

## 14. Meta審査（進行中の最重要案件）

### 却下履歴と対策
| 回 | 却下理由 | 対策 |
|---|---|---|
| 1回目 | 英語UI不足 | UI英語化・レビューモード実装 |
| 2回目 | スコープ表示・投稿実証不足 | 動画で実投稿デモ・force_reauth外し |
| 3回目 | **第1条6項「品質の高い製品」= 権限のユースケースが不明瞭** | 対策実施中（下記） |

### 3回目却下への対策（実施済み）
1. **basic権限の可視化**: `/me` `/me/media` で連携アカウントのプロフィール＋
   最近の投稿をキャプションタブ上部に表示
2. **プレビューの実データ化**: 右ペインが `your_account` / いいね1,284件 等の
   ダミーだったのを連携アカウントに連動
3. **Submission Notes の作り直し**: 3点（どの機能に必要／機能強化／UX強化）に
   正面から答える英語Notes（`design-mockups/META-REVIEW-SUBMISSION-NOTES.md`）
4. **動画絵コンテ**: 8シーン・英語ナレーション付き

### 未解決の残タスク
- 動画撮影（レビューモードで2権限に絞られたOAuth画面を撮る）
- OAuth同意画面のアプリ名「インスタやで-IG」の英語化検討（今回は保留）
- 通常モードのscope整理（未使用の `manage_messages` 等を外す）→ 審査後

### 承認後の展開（`design-mockups/TODO-after-meta-review.md`）
1. `INSIGHTS_MOCK_MODE = false` に切替（IGインサイト本番化）
2. 競合分析強化（RapidAPIで競合アカウントの全投稿分析）
3. IG側もX同様の構造化プロンプト体系に揃える

---

## 15. アーカイブ済み（参照のみ・本番では無効）

- `archive/phase3/`: パスワードリセット / 料金プラン / Google OAuth（UI導線除去）
- `server.js` 内に該当エンドポイントは残存（環境変数未設定で実質無効）

---

## 16. 次セッションのAIへ

このプロジェクトを触るとき：

1. **必ず `HANDOFF.md` を読む**（次に何をすべきか）
2. **本ファイル（DESIGN.md）で構造を把握**
3. **Meta審査進行中はIG側UIを大きく変えない**（審査資料と乖離するリスク）
4. **X側は独立実装なので自由に触ってOK**
5. **コード修正時は必ず該当箇所を Read してから編集**（記憶で書かない）
6. **コミット後は必ず `git push`**（push忘れで本番反映されない事故が過去に発生）
7. **`.env` はVPSのみ**。ローカルにはダミーしかないので、動作確認は本番で

分からないことは HANDOFF.md → 直近コミット履歴（`git log --oneline -10`）を
見れば大抵の背景は掴める。
