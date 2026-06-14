const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'data.sqlite'));

// WALモード（高速・並列読み取り対応）
db.pragma('journal_mode = WAL');

// ── テーブル作成 ──

// ユーザーテーブル
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    email      TEXT    NOT NULL UNIQUE,
    password   TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// Instagramアカウント連携テーブル（将来の複数アカウント対応済み構造）
db.exec(`
  CREATE TABLE IF NOT EXISTS instagram_accounts (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ig_user_id      TEXT    NOT NULL,
    ig_username     TEXT    NOT NULL,
    access_token    TEXT    NOT NULL,
    token_expires_at TEXT,
    connected_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, ig_user_id)
  )
`);

// 保存済みキャプション
db.exec(`
  CREATE TABLE IF NOT EXISTS saved_captions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT    NOT NULL DEFAULT '',
    caption    TEXT    NOT NULL,
    hashtags   TEXT    NOT NULL DEFAULT '',
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// usersテーブルにtag・is_adminカラムを追加（既存DBへのマイグレーション）
try { db.exec(`ALTER TABLE users ADD COLUMN tag TEXT NOT NULL DEFAULT ''`); } catch {}

// Facebook Login 経由の連携情報用カラム（Meta審査前のつなぎ用、審査降りたら削除予定）
// connection_type: 'instagram' (直接OAuth) | 'facebook' (FB Login経由)
try { db.exec(`ALTER TABLE instagram_accounts ADD COLUMN connection_type TEXT NOT NULL DEFAULT 'instagram'`); } catch {}
try { db.exec(`ALTER TABLE instagram_accounts ADD COLUMN fb_page_id TEXT NOT NULL DEFAULT ''`); } catch {}

// 料金プランカラム追加（P4）: 'free' | 'pro'
try { db.exec(`ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free'`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN plan_started_at TEXT`); } catch {}

// 複数IGアカウント対応：現在アクティブな ig_user_id
try { db.exec(`ALTER TABLE users ADD COLUMN active_ig_user_id TEXT NOT NULL DEFAULT ''`); } catch {}

// scheduled_postsテーブルにimage_urlカラムを追加（マイグレーション）
try { db.exec(`ALTER TABLE scheduled_posts ADD COLUMN image_url TEXT NOT NULL DEFAULT ''`); } catch {}

// scheduled_postsテーブルにsourceカラムを追加（マイグレーション）
// source: 'caption'=投稿管理, 'copywriting'=文章生成メモ, 'reel'=リール台本メモ
try { db.exec(`ALTER TABLE scheduled_posts ADD COLUMN source TEXT NOT NULL DEFAULT 'caption'`); } catch {}

// scheduled_postsテーブルにリトライ用カラムを追加（マイグレーション）
try { db.exec(`ALTER TABLE scheduled_posts ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE scheduled_posts ADD COLUMN last_error TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE scheduled_posts ADD COLUMN last_attempt_at TEXT`); } catch {}

// scheduled_postsテーブルにファーストコメント用カラムを追加（M）
try { db.exec(`ALTER TABLE scheduled_posts ADD COLUMN first_comment TEXT NOT NULL DEFAULT ''`); } catch {}

// ハッシュタグセット（G）
db.exec(`
  CREATE TABLE IF NOT EXISTS hashtag_sets (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT    NOT NULL,
    hashtags   TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// scheduled_postsに ig_post_id 追加（J: 投稿インサイト取得用）
try { db.exec(`ALTER TABLE scheduled_posts ADD COLUMN ig_post_id TEXT NOT NULL DEFAULT ''`); } catch {}

// パスワードリセットトークン（P1）
db.exec(`
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token      TEXT    NOT NULL UNIQUE,
    expires_at TEXT    NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// 投稿インサイトキャッシュ（J）
db.exec(`
  CREATE TABLE IF NOT EXISTS post_insights (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id       INTEGER NOT NULL UNIQUE REFERENCES scheduled_posts(id) ON DELETE CASCADE,
    impressions   INTEGER NOT NULL DEFAULT 0,
    reach         INTEGER NOT NULL DEFAULT 0,
    saved         INTEGER NOT NULL DEFAULT 0,
    likes         INTEGER NOT NULL DEFAULT 0,
    comments      INTEGER NOT NULL DEFAULT 0,
    shares        INTEGER NOT NULL DEFAULT 0,
    profile_visits INTEGER NOT NULL DEFAULT 0,
    follows       INTEGER NOT NULL DEFAULT 0,
    is_mock       INTEGER NOT NULL DEFAULT 0,
    fetched_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// スケジュール投稿
db.exec(`
  CREATE TABLE IF NOT EXISTS scheduled_posts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ig_user_id   TEXT,
    title        TEXT    NOT NULL DEFAULT '',
    caption      TEXT    NOT NULL,
    hashtags     TEXT    NOT NULL DEFAULT '',
    scheduled_at TEXT,
    status       TEXT    NOT NULL DEFAULT 'draft',
    created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// ユーザープロフィール（初期カスタマイズ）
db.exec(`
  CREATE TABLE IF NOT EXISTS user_profiles (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    genre            TEXT NOT NULL DEFAULT '',
    goal             TEXT NOT NULL DEFAULT '',
    target_demo      TEXT NOT NULL DEFAULT '',
    target_pain      TEXT NOT NULL DEFAULT '',
    target_desire    TEXT NOT NULL DEFAULT '',
    concept          TEXT NOT NULL DEFAULT '',
    tone             TEXT NOT NULL DEFAULT '',
    forbidden        TEXT NOT NULL DEFAULT '',
    themes           TEXT NOT NULL DEFAULT '',
    differentiation  TEXT NOT NULL DEFAULT '',
    updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// ════════════════════════════════════════
// X (Twitter) 機能用テーブル ── 既存IG機能とは完全に独立
// ════════════════════════════════════════

// X アカウント戦略プロフィール（X初期設定で設定）
db.exec(`
  CREATE TABLE IF NOT EXISTS x_profiles (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    handle           TEXT NOT NULL DEFAULT '',
    genre            TEXT NOT NULL DEFAULT '',
    goal             TEXT NOT NULL DEFAULT '',
    target           TEXT NOT NULL DEFAULT '',
    concept          TEXT NOT NULL DEFAULT '',
    tone             TEXT NOT NULL DEFAULT '',
    forbidden        TEXT NOT NULL DEFAULT '',
    themes           TEXT NOT NULL DEFAULT '',
    bio              TEXT NOT NULL DEFAULT '',
    updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// X 投稿（生成・予約・スレッド）。投稿は Web Intent でユーザー手動 → status は手動申告
db.exec(`
  CREATE TABLE IF NOT EXISTS x_posts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL DEFAULT 'post',
    title        TEXT NOT NULL DEFAULT '',
    body         TEXT NOT NULL DEFAULT '',
    thread_json  TEXT NOT NULL DEFAULT '',
    scheduled_at TEXT,
    status       TEXT NOT NULL DEFAULT 'draft',
    tweet_url    TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// 既存環境向けマイグレーション
try { db.exec(`ALTER TABLE x_profiles ADD COLUMN strategy_json TEXT NOT NULL DEFAULT ''`); } catch {}

// X アカウント連携情報（OAuth 2.0 で取得）
db.exec(`
  CREATE TABLE IF NOT EXISTS x_accounts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    x_user_id        TEXT NOT NULL,
    handle           TEXT NOT NULL,
    name             TEXT NOT NULL DEFAULT '',
    bio              TEXT NOT NULL DEFAULT '',
    avatar_url       TEXT NOT NULL DEFAULT '',
    followers_count  INTEGER NOT NULL DEFAULT 0,
    following_count  INTEGER NOT NULL DEFAULT 0,
    access_token     TEXT NOT NULL DEFAULT '',
    refresh_token    TEXT NOT NULL DEFAULT '',
    token_expires_at TEXT,
    connected_at     TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// X インサイト（ユーザーが「更新」ボタンを押した時だけ取得 → キャッシュ）
db.exec(`
  CREATE TABLE IF NOT EXISTS x_insights (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tweet_id     TEXT NOT NULL DEFAULT '',
    tweet_url    TEXT NOT NULL DEFAULT '',
    body         TEXT NOT NULL DEFAULT '',
    views        INTEGER NOT NULL DEFAULT 0,
    likes        INTEGER NOT NULL DEFAULT 0,
    retweets     INTEGER NOT NULL DEFAULT 0,
    replies      INTEGER NOT NULL DEFAULT 0,
    quotes       INTEGER NOT NULL DEFAULT 0,
    bookmarks    INTEGER NOT NULL DEFAULT 0,
    is_mock      INTEGER NOT NULL DEFAULT 0,
    fetched_at   TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, tweet_id)
  )
`);

module.exports = db;
