# Phase 3 アーカイブ

このフォルダには Phase 3 で実装した「未公開」機能の HTML が保管されています。

## 内容

| ファイル | 機能 | 関連サーバーコード |
|---------|------|-----------------|
| `pricing.html` | 料金プラン UI（FREE/PRO 比較表 + FAQ） | `server.js` の `// 料金プラン（P4）` セクション |
| `reset-password.html` | パスワードリセット入力ページ | `server.js` の `// パスワードリセット（P1）` セクション |

## 復活させるには

1. このフォルダから `public/` 直下にファイルを戻す
   ```bash
   git mv archive/phase3/pricing.html public/pricing.html
   git mv archive/phase3/reset-password.html public/reset-password.html
   ```
2. `public/index.html` のサイドメニューに料金プランのリンクを再追加
3. `public/login.html` に「パスワードを忘れた方」リンクと Google ログインボタンを再追加
4. 必要に応じて環境変数を設定：
   - `RESEND_API_KEY`, `RESEND_FROM`, `APP_BASE_URL`（パスワードリセット用）
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`（Google OAuth 用）

## DB スキーマ

以下のテーブル/カラムは `db.js` に残してあります（破壊的変更を避けるため）：

- `password_reset_tokens` テーブル
- `users.plan` カラム
- `users.plan_started_at` カラム

## サーバーAPIエンドポイント

以下は `server.js` に残してありますが、環境変数未設定 or アクセス導線なしのため事実上無効化されています：

- `POST /auth/forgot-password`
- `GET /auth/reset-password/verify`
- `POST /auth/reset-password`
- `GET /auth/google`
- `GET /auth/google/callback`
- `GET /auth/google/enabled`
- `GET /api/me/plan`
- `PATCH /api/admin/users/:id/plan`
