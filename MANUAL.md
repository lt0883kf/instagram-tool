# Willgram 操作マニュアル

**バージョン:** 1.0  
**最終更新:** 2026年5月  
**サービスURL:** https://willgram2.com

---

## 目次

1. [システム概要](#1-システム概要)
2. [ユーザー登録・ログイン](#2-ユーザー登録ログイン)
3. [Instagram連携](#3-instagram連携)
4. [キャプション生成タブ](#4-キャプション生成タブ)
5. [画像内テキストタブ](#5-画像内テキストタブ)
6. [マーケ相談タブ](#6-マーケ相談タブ)
7. [リール台本タブ](#7-リール台本タブ)
8. [競合分析タブ](#8-競合分析タブ)
9. [管理タブ（予約投稿）](#9-管理タブ予約投稿)
10. [管理者ページ](#10-管理者ページ)
11. [VPS管理](#11-vps管理)
12. [トラブルシューティング](#12-トラブルシューティング)

---

## 1. システム概要

WillgramはInstagramの投稿を効率化するためのWebツールです。

### 主な機能
- AIによるキャプション・ハッシュタグ自動生成
- Instagram単枚・カルーセル投稿
- 予約投稿・自動投稿
- 競合アカウント分析
- リール台本生成
- マーケティング相談AI

### 技術構成
| 項目 | 内容 |
|------|------|
| サーバー | ConoHa VPS（Ubuntu 22.04）|
| ドメイン | willgram2.com（お名前.com）|
| Node.js | v20系（PM2で管理）|
| DB | SQLite（better-sqlite3）|
| 画像ホスティング | Cloudinary（無料枠）|
| AI | Google Gemini API |
| Instagram API | Meta Graph API v21.0 |

---

## 2. ユーザー登録・ログイン

### 新規登録
1. https://willgram2.com にアクセス
2. 「新規登録」をクリック
3. メールアドレス・パスワードを入力して登録

### ログイン
1. メールアドレス・パスワードを入力
2. 「ログイン」をクリック

> ⚠️ 現在はMetaアプリが開発モードのため、**Instagramの自動投稿機能はMetaのダッシュボードでテスターとして追加されたアカウントのみ**利用可能です。審査通過後は全ユーザーが利用できます。

---

## 3. Instagram連携

### 初回連携手順
1. ログイン後、右上のメールアドレスをクリック
2. 「Instagramと連携する」ボタンをクリック
3. InstagramのOAuth画面が開く
4. Instagramアカウントでログインし、権限を許可
5. 画面上部に `@アカウント名` が表示されれば連携完了

### 連携解除
1. 右上のメールアドレスをクリック
2. 連携済みアカウントの右にある「解除」をクリック

> ⚠️ **注意：** Instagramアカウントは**Instagramビジネスアカウント**または**クリエイターアカウント**である必要があります。個人アカウントは連携できません。

---

## 4. キャプション生成タブ

Instagramに投稿するキャプションをAIが自動生成します。

### 基本的な使い方

#### ① 素材をアップロード（任意）
- 左パネル上部の点線エリアをクリック、またはファイルをドラッグ&ドロップ
- 画像を複数枚アップロードすると**カルーセル投稿**になります（最大10枚）
- アップロードした画像は右パネルのプレビューに反映されます

#### ② 設定を入力
| 項目 | 説明 |
|------|------|
| テーマ | 投稿のテーマ・ジャンル（例：カフェ紹介、新商品告知）|
| ターゲット | 想定読者（例：20代女性、起業家）|
| 文体 | トーン（例：親しみやすい、プロフェッショナル）|
| 追加指示 | その他の要望（例：英語ハッシュタグも含める）|

#### ③ キャプション生成
- テキストエリアに投稿の概要・指示を入力
- 「送信」ボタンをクリック
- AIがキャプション＋ハッシュタグを生成

#### ④ キャプション編集
- 右パネルの「キャプションを編集」エリアで直接編集可能
- リアルタイムでプレビューに反映されます
- 文字数カウンター表示（最大2200文字）

#### ⑤ Instagramに投稿
- 「📤 Instagramに投稿する」ボタンをクリック
- 単枚の場合：通常投稿
- 複数枚の場合：カルーセル投稿

#### ⑥ 予約投稿として保存
- 「📅 予約投稿へ」ボタンをクリック
- 画像＋キャプションが管理タブに保存されます
- 管理タブで予約日時を設定できます

---

## 5. 画像内テキストタブ

Canva等で使用できるカルーセル画像生成のためのプロンプトを作成します。

### 使い方
1. チャット欄にテーマや要件を入力
2. AIがCanva向けの画像生成プロンプトを出力
3. 出力されたプロンプトをCanvaのAI機能にコピー&ペースト

---

## 6. マーケ相談タブ

Instagram運用に関するマーケティングの相談ができます。

### 使い方
1. 相談内容をチャット欄に入力（日本語OK）
2. AIがInstagram運用に特化したアドバイスを回答
3. 「新しい会話」ボタンで会話をリセット

### 活用例
- 「フォロワーが増えない原因は？」
- 「投稿のベストな時間帯は？」
- 「競合との差別化戦略を教えて」

---

## 7. リール台本タブ

Instagram Reels用の台本をAIが生成します。

### 使い方
1. リールのテーマ・内容をチャット欄に入力
2. AIが構成・台本・BGMアドバイスを出力

---

## 8. 競合分析タブ

競合アカウントのハッシュタグ戦略を分析します。

### 使い方
1. 左サイドバーに分析したいアカウント名やジャンルを入力
2. 中央のチャットでAIに分析を依頼
3. 右パネルのハッシュタグ検索機能でトレンドを確認

---

## 9. 管理タブ（予約投稿）

投稿の作成・管理・予約投稿ができます。

### 新規投稿作成
1. 「＋ 新規作成」ボタンをクリック
2. 以下を入力：
   - **タイトル**（管理用メモ）
   - **キャプション**
   - **ハッシュタグ**
   - **投稿画像**（クリックして選択）
   - **予約日時**（任意）
3. 「保存する」をクリック

### 予約投稿の設定
- 予約日時を設定した投稿は「予約済み」ステータスになります
- 指定時刻になると**自動でInstagramに投稿**されます
- 画像が設定されていない投稿は自動投稿されません

### 即時投稿
1. 投稿カードの「📤 投稿する」ボタンをクリック
2. 画像が未設定の場合はモーダルで画像を選択
3. 「今すぐ投稿」をクリック

### ステータス一覧
| ステータス | 説明 |
|-----------|------|
| 下書き | 予約日時なし・未投稿 |
| 予約済み | 予約日時あり・未投稿 |
| 投稿済み | 投稿完了 |

---

## 10. 管理者ページ

管理者アカウントのみアクセスできる管理画面です。

### アクセス方法
1. 管理者アカウントでログイン
2. 右上のメールアドレスをクリック
3. 「🔧 管理者ページ」をクリック
4. または直接 https://willgram2.com/admin.html にアクセス

### 機能
- **ユーザー一覧**：登録ユーザーの確認
- **Instagram連携状況**：各ユーザーの連携状況
- **タグ付け**：ユーザーに自由テキストでタグを設定
- **ユーザー削除**：アカウントの削除

### 管理者アカウントの追加
VPSの `.env` ファイルに追加します：
```
ADMIN_EMAILS=admin@example.com,admin2@example.com
```
カンマ区切りで複数追加可能。変更後は `pm2 restart instagram-tool` が必要です。

---

## 11. VPS管理

### SSH接続
```bash
ssh root@160.251.180.34
```

### よく使うコマンド

#### アプリ状態確認
```bash
pm2 status
```

#### ログ確認
```bash
pm2 logs instagram-tool --lines 50
```

#### アプリ再起動
```bash
pm2 restart instagram-tool
```

#### 最新コードをデプロイ
```bash
cd /var/www/instagram-tool && git pull && pm2 restart instagram-tool
```

#### npmパッケージを追加した場合
```bash
cd /var/www/instagram-tool && git pull && npm install && pm2 restart instagram-tool
```

### 環境変数（.env）の場所
```
/var/www/instagram-tool/.env
```

#### .envの主な項目
| 変数名 | 説明 |
|--------|------|
| `INSTAGRAM_APP_ID` | MetaアプリのID |
| `INSTAGRAM_APP_SECRET` | MetaアプリのSecret |
| `INSTAGRAM_REDIRECT_URI` | OAuthコールバックURL |
| `GEMINI_API_KEY` | Google Gemini APIキー |
| `CLOUDINARY_CLOUD_NAME` | Cloudinaryのクラウド名 |
| `CLOUDINARY_API_KEY` | CloudinaryのAPIキー |
| `CLOUDINARY_API_SECRET` | CloudinaryのAPIシークレット |
| `IMGBB_API_KEY` | ImgBB APIキー（現在はCloudinary使用）|
| `ADMIN_EMAILS` | 管理者メールアドレス（カンマ区切り）|
| `JWT_SECRET` | JWT署名キー |

### Nginx管理
```bash
# 設定確認
nginx -t

# 再起動
systemctl restart nginx

# 設定ファイルの場所
/etc/nginx/sites-available/instagram-tool
```

### SSL証明書（Let's Encrypt）
証明書は自動更新されます。手動で確認する場合：
```bash
certbot renew --dry-run
```

---

## 12. トラブルシューティング

### サイトにアクセスできない
1. `pm2 status` でアプリが `online` か確認
2. `systemctl status nginx` でNginxが動いているか確認
3. `pm2 restart instagram-tool` でアプリを再起動

### Instagram連携できない
- MetaダッシュボードのリダイレクトURIに `https://willgram2.com/auth/instagram/callback` が登録されているか確認
- ビジネス/クリエイターアカウントであるか確認
- アプリが開発モードの場合はMetaのテスターとして追加が必要

### 投稿に失敗する（Only photo or video...）
- 画像がCloudinaryに正常にアップロードされているかログで確認
- `pm2 logs instagram-tool` でエラー内容を確認

### 予約投稿が自動投稿されない
- 投稿に画像URLが設定されているか確認（画像なしはスキップ）
- `pm2 logs instagram-tool` に `[SCHEDULER]` ログが出ているか確認
- 予約日時のフォーマットを確認（`YYYY-MM-DDTHH:MM`形式）

### DBを直接確認したい
```bash
sqlite3 /var/www/instagram-tool/data.sqlite

# ユーザー一覧
SELECT * FROM users;

# 予約投稿一覧
SELECT id, title, status, scheduled_at, image_url FROM scheduled_posts;

# Instagram連携一覧
SELECT * FROM instagram_accounts;
```

---

## Meta審査について

### 現在の状況
- 審査申請済み（2026年5月時点）
- 申請権限：`instagram_business_basic`・`instagram_business_content_publish`

### 審査通過後の手順
1. Meta Dashboardでアプリを「ライブ」に切り替え
2. https://willgram2.com で全ユーザーがInstagram連携可能になります

### 審査に関するメール連絡先
- info@osakavictor.com

---

*© 2026 株式会社victor. Willgram*
