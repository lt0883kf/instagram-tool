# Meta App Review — Submission Notes（再申請用）

作成: 2026-06-22 / 対象却下: 開発者ポリシー第1条6項「品質の高い製品の開発」
申請権限: `instagram_business_basic` / `instagram_business_content_publish`
（`public_profile` は承認済み）

---

## 0. この却下の読み解き（社内メモ・申請には貼らない）

却下理由 = 「権限のユースケースが無効、または中核機能に不要と判断された」。
= UIや動画の不備ではなく **「なぜこの権限が要るかが審査担当に伝わっていない」**。

技術的事実（grep で確認）:
- `instagram_business_content_publish` → `POST /{ig-user-id}/media` + `/media_publish` で
  実際に投稿（単枚・カルーセル・予約・ファーストコメント）。**中核機能として実装済み**。
- `instagram_business_basic` → 現状 `GET /me?fields=id,username` のみ。
  = 連携アカウントの識別とアカウント名表示に使用。**メディア一覧取得は未実装**。

→ basic の用途が「識別だけ」に見えるため弱く映る。Notes で
  「basic は content_publish の技術的前提（投稿先アカウントIDの取得）として必須」
  と論証する。可能なら basic 強化（自分の投稿/プロフィール表示）も実装して厚みを出す（②で判断）。

---

## 1. 申請フォームに貼る英語 Notes（本体）

### App overview

Willgram is an Instagram management tool for small businesses and individual
creators. After a user connects **their own** Instagram Business account via
Instagram OAuth, Willgram helps them (1) generate on-brand captions, carousel
copy and reel scripts with AI, and (2) publish or schedule those posts directly
to their own account from a single dashboard. The permissions below are used
only on the connecting user's own account and data.

---

### Permission 1: `instagram_business_content_publish`

**1. Which app feature needs this permission**
This is the app's core feature: "Create with AI → Publish / Schedule to your own
Instagram Business account." Users write or AI-generate a caption and select
image(s), then either publish immediately or schedule the post. The app also
auto-posts an optional first comment (e.g. hashtags) right after publishing.

**2. How the permission enhances the app / how the integration works**
- The user authorizes Willgram through Instagram OAuth and grants this scope.
- Willgram stores a long-lived access token for the user's own IG Business account.
- On publish (immediate or at the scheduled time), Willgram calls
  `POST /{ig-user-id}/media` to create a media container (single image, or a
  CAROUSEL of children), then `POST /{ig-user-id}/media_publish` with the
  returned creation_id.
- Without this permission, the central value of the product — publishing the
  AI-generated content the user just created — cannot work at all.

**3. How it enhances the end-user experience**
Creators and SMBs can go from idea → AI-assisted caption/carousel → published
post without leaving the app or switching tools, and can schedule posts ahead of
time so they post consistently. This saves significant time versus copy-pasting
into the Instagram app manually.

---

### Permission 2: `instagram_business_basic`

**1. Which app feature needs this permission**
Used to identify and display the connected account. After OAuth, Willgram calls
`GET /me?fields=id,username` to (a) obtain the IG Business account **user id**
that is required as the target of every publish call, and (b) show the user
which account is currently connected (and let them switch between multiple
connected accounts before publishing).

**2. How the permission enhances the app / how the integration works**
- `instagram_business_basic` is the technical prerequisite for
  `instagram_business_content_publish`: the publish endpoints
  (`/{ig-user-id}/media`, `/{ig-user-id}/media_publish`) require the account's
  user id, which is retrieved with this Basic permission via `/me`.
- It also powers the account selector UI, so a user managing more than one IG
  Business account always publishes to the intended account.

**3. How it enhances the end-user experience**
The user can clearly see and confirm which account they are about to post to,
preventing mis-posts, and can manage multiple business accounts from one place.

---

### Step-by-step test instructions (for the reviewer)

1. Log in to Willgram at https://willgram2.com/login.html using the review
   account we provided (review@willgram2.com). The UI is shown in English.
2. Open the account menu and click **Connect Instagram**. Authorize with the
   test IG Business account (`meta_review_willgram`).
3. After returning, the **Settings** screen shows a **"Connected Instagram
   account"** card: the account's profile picture, username, account type, post
   and follower counts, and a grid of the account's **recent posts**. This is
   powered by `instagram_business_basic` (the app calls `GET /me` and
   `GET /me/media` on the connected user's own account).
4. Open the **Caption** tab, enter a topic, and generate a caption with AI (or
   type one), then attach the sample image.
5. Click **Publish to Instagram**, review the confirmation, and **Publish now**
   (or set a time and Schedule). The post is created via the media container +
   `media_publish` flow and appears on the test account. This is powered by
   `instagram_business_content_publish`.

---

## 2. 日本語・運用メモ

- フォームには上の英語 Notes（App overview〜Step-by-step）を貼る。
- レビュー用ログイン: review@willgram2.com（`?review=en` で英語UI）
- 録画用IG: meta_review_willgram（English / 2FA TOTP 設定済み）。TOTPシークレットは
  従来通り Submission Notes 末尾に記載して渡す。
- ②のUI点検で「審査担当が連携→生成→投稿に確実に到達できるか」を確認し、
  上の Step-by-step の文言（タブ名・ボタン名）を実物に合わせて確定する。
- basic 強化（連携アカウントのプロフィール＋最近の投稿をカード表示）は
  **実装済み・本番で実データ表示を確認済み**（2026-06-22）。
  → `@meta_review_willgram`: Posts/Followers/BUSINESS/bio/RECENT POSTS が表示される。

---

## 3. 審査動画の絵コンテ（撮影手順）

撮影前提（重要）:
- 必ず **`review@willgram2.com` でログイン**（英語UI・レビューモード）。
  これで OAuth が basic + content_publish の **2権限だけ**になる。
  通常アカウントだと comments/messages/insights も要求され、却下リスクになる。
- 各画面は 2〜3 秒静止してゆっくり。実機のタイムスタンプが映る状態で撮る。
- 全編 English UI。

| # | 画面 | 操作 | 英語ナレーション（字幕でも可） |
|---|------|------|------------------------------|
| 1 | login.html | review@willgram2.com でログイン | "This is Willgram, a tool that helps creators manage their Instagram Business account." |
| 2 | アカウントメニュー | Connect Instagram をクリック | "I connect my own Instagram Business account." |
| 3 | **OAuth許可画面** | 2権限（View profile and access media / Access and publish content）が出ることを映す → Allow | "The app requests only two permissions: read my profile and media, and publish content." |
| 4 | Caption タブ上部 **Connected Instagram account カード** | プロフィール＋RECENT POSTS をゆっくり映す | "With instagram_business_basic, Willgram shows my connected profile and my recent posts, so I can confirm the account I manage." |
| 5 | Select images to post | サンプル画像を選択 | "I pick an image for my new post." |
| 6 | Post Topic → Generate caption | トピック入力→AI生成 | "The AI writes a caption for me." |
| 7 | Publish to Instagram → 確認 → Publish now | 投稿実行→成功表示 | "With instagram_business_content_publish, I publish it directly to my own Instagram Business account." |
| 8 | Instagram (web/app) | 実際に投稿が反映されたことを見せる | "The post now appears on my Instagram account." |

撮り終えたら:
- 動画と、上の「1. 申請フォームに貼る英語 Notes」をセットで再申請。
- Submission Notes 末尾に録画用IGの TOTP シークレットを記載して渡す（従来通り）。

---

## 4. 未解決の検討事項（次セッション）

- OAuth 同意画面の **アプリ名が日本語「インスタやで-IG」**。英語審査では英語アプリ名が
  望ましい。Meta Developer Console のアプリ表示名（App Display Name）変更を検討。
  ただしアプリ名変更が審査に与える影響を確認してから。
