require('dotenv').config();
const express = require('express');
const fetch = require('node-fetch');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const FormData = require('form-data');
const sharp = require('sharp');
const cloudinary = require('cloudinary').v2;
const cron = require('node-cron');
const db = require('./db');

// Cloudinary設定
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// アップロード設定
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, 'public/uploads')),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 8 * 1024 * 1024 } });

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret';
const SALT_ROUNDS = 10;

function authCookie(value, req, maxAge = 60 * 60 * 24 * 30) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const secure = isHttps ? '; Secure' : '';
  return `token=${value}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

function isReviewEmail(email) {
  const reviewEmails = (process.env.REVIEW_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  return !!email && reviewEmails.includes(email.toLowerCase());
}

app.use(express.json());

// ── Cookie パーサー（軽量・ライブラリ不要）──
function parseCookies(req) {
  const raw = req.headers.cookie || '';
  return Object.fromEntries(raw.split(';').map(c => {
    const [k, ...v] = c.trim().split('=');
    return [k, decodeURIComponent(v.join('='))];
  }).filter(([k]) => k));
}

// ── JWT 認証ミドルウェア ──
function requireAuth(req, res, next) {
  const cookies = parseCookies(req);
  const token = cookies.token;
  if (!token) return res.status(401).json({ error: 'ログインが必要です' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'セッションが無効です。再ログインしてください' });
  }
}

// ── 管理者認証ミドルウェア ──
function requireAdmin(req, res, next) {
  const cookies = parseCookies(req);
  const token = cookies.token;
  if (!token) return res.status(401).json({ error: 'ログインが必要です' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase());
    if (!adminEmails.includes(req.user.email.toLowerCase())) {
      return res.status(403).json({ error: 'アクセス権限がありません' });
    }
    next();
  } catch {
    return res.status(401).json({ error: 'セッションが無効です。再ログインしてください' });
  }
}

// ── 静的ファイル ──
// uploadsはngrokのブラウザ警告を無効化してInstagram APIがアクセスできるようにする
app.use('/uploads', (req, res, next) => {
  res.setHeader('ngrok-skip-browser-warning', 'true');
  next();
}, express.static(path.join(__dirname, 'public/uploads')));
app.use(express.static(path.join(__dirname, 'public')));

// ════════════════════════════════════════
// 認証 API
// ════════════════════════════════════════

// 会員登録
app.post('/auth/register', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'メールアドレスとパスワードは必須です' });
  if (password.length < 8) return res.status(400).json({ error: 'パスワードは8文字以上にしてください' });

  try {
    const hash = await bcrypt.hash(password, SALT_ROUNDS);
    const result = db.prepare('INSERT INTO users (email, password) VALUES (?, ?)').run(email, hash);
    const token = jwt.sign({ id: result.lastInsertRowid, email }, JWT_SECRET, { expiresIn: '30d' });
    res.setHeader('Set-Cookie', authCookie(token, req));
    res.json({ ok: true, email, reviewMode: isReviewEmail(email) });
  } catch (e) {
    if (e.message?.includes('UNIQUE')) return res.status(409).json({ error: 'このメールアドレスは既に登録されています' });
    console.error('[REGISTER ERROR]', e.message);
    res.status(500).json({ error: '登録に失敗しました' });
  }
});

// ログイン
app.post('/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'メールアドレスとパスワードは必須です' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) return res.status(401).json({ error: 'メールアドレスまたはパスワードが違います' });

  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(401).json({ error: 'メールアドレスまたはパスワードが違います' });

  const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
  res.setHeader('Set-Cookie', authCookie(token, req));
  res.json({ ok: true, email: user.email, reviewMode: isReviewEmail(user.email) });
});

// ログアウト
app.post('/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', authCookie('', req, 0));
  res.json({ ok: true });
});

// ════════════════════════════════════════
// 【アーカイブ済み】Google OAuth（P3）
// ════════════════════════════════════════
// UI からの導線は archive/phase3/ に退避済み。
// エンドポイント自体は残してあるが、.env の GOOGLE_CLIENT_ID 未設定で 503 を返す。
// 復活させる場合は public/login.html と archive/phase3/README.md を参照。
// .env に GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI が必要。
function googleOauthEnabled() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI);
}

app.get('/auth/google/enabled', (req, res) => {
  res.json({ enabled: googleOauthEnabled() });
});

app.get('/auth/google', (req, res) => {
  if (!googleOauthEnabled()) return res.status(503).send('Google ログインは現在利用できません');
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'offline',
    prompt: 'consent'
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

app.get('/auth/google/callback', async (req, res) => {
  if (!googleOauthEnabled()) return res.status(503).send('Google ログインは現在利用できません');
  const { code } = req.query;
  if (!code) return res.status(400).send('認証コードがありません');

  try {
    // コード → アクセストークン
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code'
      })
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) throw new Error('トークン取得失敗');

    // プロフィール取得
    const profRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { 'Authorization': `Bearer ${tokenData.access_token}` }
    });
    const profile = await profRes.json();
    if (!profile.email) throw new Error('メールアドレスが取得できませんでした');

    const email = profile.email.toLowerCase();
    // 既存ユーザー or 新規作成
    let user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
    if (!user) {
      // ランダムパスワード（後で /auth/forgot-password で再設定可能）
      const randomPw = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
      const r = db.prepare('INSERT INTO users (email, password) VALUES (?, ?)').run(email, randomPw);
      user = { id: r.lastInsertRowid, email };
      console.log(`✅ [GOOGLE-OAUTH] 新規ユーザー作成: ${email}`);
    }
    // JWT発行 & クッキー設定
    const token = jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
    res.setHeader('Set-Cookie', `token=${token}; HttpOnly; Path=/; Max-Age=${30*24*3600}; SameSite=Strict`);
    res.redirect('/index.html');
  } catch (e) {
    console.error('❌ [GOOGLE-OAUTH ERROR]', e.message);
    res.redirect('/login.html?google_error=' + encodeURIComponent(e.message));
  }
});

// ════════════════════════════════════════
// 【アーカイブ済み】パスワードリセット（P1）
// ════════════════════════════════════════
// UI からの導線は archive/phase3/ に退避済み。
// エンドポイント自体は残してあるが、UI から呼び出せないため事実上無効。
// 復活させる場合は public/login.html と archive/phase3/README.md を参照。
const crypto = require('crypto');

// メール送信（Resend API使用、未設定時はコンソール出力フォールバック）
async function sendEmail({ to, subject, html, text }) {
  const apiKey = process.env.RESEND_API_KEY;
  const fromAddr = process.env.RESEND_FROM || 'Willgram <noreply@willgram.app>';
  if (!apiKey) {
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('📧 [EMAIL FALLBACK] RESEND_API_KEY未設定 - コンソール出力のみ');
    console.log(`   To: ${to}`);
    console.log(`   Subject: ${subject}`);
    console.log(`   Text:\n${text}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    return { ok: true, fallback: true };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: fromAddr, to: [to], subject, html, text })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'メール送信失敗');
  return data;
}

// リセットリクエスト（メールアドレスが存在するかは返さない＝列挙攻撃対策）
app.post('/auth/forgot-password', async (req, res) => {
  const { email } = req.body;
  if (!email?.trim()) return res.status(400).json({ error: 'メールアドレスを入力してください' });
  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email.trim().toLowerCase());

  if (user) {
    // 既存の未使用トークンを無効化
    db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE user_id = ? AND used = 0').run(user.id);
    // 新トークン生成（32バイトの hex = 64文字）
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' '); // 1時間有効
    db.prepare('INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (?, ?, ?)')
      .run(user.id, token, expiresAt);
    const baseUrl = process.env.APP_BASE_URL || `${req.protocol}://${req.get('host')}`;
    const resetUrl = `${baseUrl}/reset-password.html?token=${token}`;
    try {
      await sendEmail({
        to: user.email,
        subject: '【Willgram】パスワード再設定のご案内',
        text: `Willgramのパスワード再設定リクエストを受け付けました。\n\n以下のリンクから新しいパスワードを設定してください（有効期限：1時間）。\n\n${resetUrl}\n\nもしこのメールに心当たりがない場合は、無視してください。`,
        html: `<p>Willgramのパスワード再設定リクエストを受け付けました。</p>
<p>以下のボタンから新しいパスワードを設定してください（有効期限：1時間）。</p>
<p><a href="${resetUrl}" style="display:inline-block;padding:10px 20px;background:#1a1a1a;color:#fff;text-decoration:none;border-radius:6px;">パスワードを再設定する</a></p>
<p style="font-size:12px;color:#666;">URL直接アクセスの場合: <br>${resetUrl}</p>
<p style="font-size:12px;color:#999;">もしこのメールに心当たりがない場合は、無視してください。</p>`
      });
    } catch (e) {
      console.error('[forgot-password] メール送信失敗:', e.message);
    }
  }
  // 列挙攻撃対策：ユーザー存在に関わらず同じレスポンス
  res.json({ ok: true, message: 'メールアドレスが登録されていれば、リセット手順をお送りしました' });
});

// トークン検証（リセットページの表示前チェック）
app.get('/auth/reset-password/verify', (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'トークンが指定されていません' });
  const row = db.prepare(`
    SELECT t.*, u.email FROM password_reset_tokens t
    JOIN users u ON u.id = t.user_id
    WHERE t.token = ? AND t.used = 0 AND datetime(t.expires_at) > datetime('now')
  `).get(token);
  if (!row) return res.status(400).json({ error: 'トークンが無効または期限切れです' });
  res.json({ ok: true, email: row.email });
});

// パスワード更新
app.post('/auth/reset-password', async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) return res.status(400).json({ error: 'トークンとパスワードが必要です' });
  if (password.length < 8) return res.status(400).json({ error: 'パスワードは8文字以上で設定してください' });
  const row = db.prepare(`
    SELECT * FROM password_reset_tokens
    WHERE token = ? AND used = 0 AND datetime(expires_at) > datetime('now')
  `).get(token);
  if (!row) return res.status(400).json({ error: 'トークンが無効または期限切れです' });

  const hash = await bcrypt.hash(password, 10);
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, row.user_id);
  db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE id = ?').run(row.id);
  console.log(`🔐 [PASSWORD-RESET] user_id=${row.user_id} 完了`);
  res.json({ ok: true, message: 'パスワードを更新しました。ログイン画面からサインインしてください' });
});

// ログイン状態確認（ページ読み込み時に呼ぶ）
app.get('/auth/me', requireAuth, (req, res) => {
  const igAccounts = db.prepare(
    'SELECT ig_user_id, ig_username, connected_at, token_expires_at, connection_type FROM instagram_accounts WHERE user_id = ? ORDER BY id ASC'
  ).all(req.user.id);
  const u = db.prepare('SELECT active_ig_user_id FROM users WHERE id = ?').get(req.user.id);
  res.json({
    email: req.user.email,
    igAccounts,
    activeIgUserId: u?.active_ig_user_id || (igAccounts[0]?.ig_user_id || ''),
    reviewMode: isReviewEmail(req.user.email)
  });
});

// ════════════════════════════════════════
// Instagram OAuth（Meta App設定後に有効化）
// ════════════════════════════════════════

// Instagram Business Login OAuth画面へリダイレクト
app.get('/auth/instagram', requireAuth, (req, res) => {
  const appId = process.env.INSTAGRAM_APP_ID;
  const redirectUri = process.env.INSTAGRAM_REDIRECT_URI;
  if (!appId) return res.status(503).send('Meta App IDが設定されていません。.envを確認してください。');

  const state = jwt.sign({ userId: req.user.id }, JWT_SECRET, { expiresIn: '10m' });
  const review = isReviewEmail(req.user.email);
  const scope = review
    ? 'instagram_business_basic,instagram_business_content_publish'
    : 'instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments,instagram_business_content_publish,instagram_business_manage_insights';
  // Meta審査用レビューアカウントは、Instagram側のOAuth画面も英語で表示させる（hl=en）
  const hl = review ? '&hl=en' : '';
  // 通常ユーザーは force_reauth=true（アカウント切替のため毎回再認証）。
  // レビューアカウントは force_reauth を外す：強制再認証→2FA割り込みでOAuthが
  // 途切れリダイレクトされない問題を回避。信頼済みセッションで許可ダイアログに直行する。
  const reauth = review ? '' : 'force_reauth=true&';
  const url = `https://www.instagram.com/oauth/authorize?${reauth}client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scope}&state=${encodeURIComponent(state)}&response_type=code${hl}`;
  res.redirect(url);
});

// OAuthコールバック
app.get('/auth/instagram/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.redirect('/index.html?ig_error=' + encodeURIComponent(error));
  if (!code || !state) return res.redirect('/index.html?ig_error=invalid_callback');

  try {
    const { userId } = jwt.verify(state, JWT_SECRET);

    // コード → 短期アクセストークン
    const tokenParams = new URLSearchParams({
      client_id: process.env.INSTAGRAM_APP_ID,
      client_secret: process.env.INSTAGRAM_APP_SECRET,
      grant_type: 'authorization_code',
      redirect_uri: process.env.INSTAGRAM_REDIRECT_URI,
      code
    });
    const tokenRes = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      body: tokenParams
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) throw new Error('トークン取得失敗: ' + JSON.stringify(tokenData));

    // 短期トークン → 長期トークン（60日有効）
    const longRes = await fetch(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_id=${process.env.INSTAGRAM_APP_ID}&client_secret=${process.env.INSTAGRAM_APP_SECRET}&access_token=${tokenData.access_token}`);
    const longData = await longRes.json();
    const accessToken = longData.access_token || tokenData.access_token;

    // ユーザー情報取得（IDはprofile.idを正として使う）
    const profileRes = await fetch(`https://graph.instagram.com/v21.0/me?fields=id,username&access_token=${accessToken}`);
    const profile = await profileRes.json();
    console.log(`[PROFILE]`, JSON.stringify(profile));
    const igUserId = profile.id?.toString() || tokenData.user_id?.toString();
    const igUsername = profile.username || igUserId;

    // DBに保存（既存は上書き）
    db.prepare(`
      INSERT INTO instagram_accounts (user_id, ig_user_id, ig_username, access_token, token_expires_at)
      VALUES (?, ?, ?, ?, datetime('now', '+59 days'))
      ON CONFLICT(user_id, ig_user_id) DO UPDATE SET
        ig_username      = excluded.ig_username,
        access_token     = excluded.access_token,
        token_expires_at = excluded.token_expires_at,
        connected_at     = datetime('now')
    `).run(userId, igUserId, igUsername, accessToken);

    console.log(`✅ [INSTAGRAM] @${igUsername} 連携完了 (user_id=${userId})`);
    // アクティブIGが未設定なら、今連携したIGをアクティブに設定
    const user = db.prepare('SELECT email, active_ig_user_id FROM users WHERE id = ?').get(userId);
    if (!user?.active_ig_user_id) {
      db.prepare('UPDATE users SET active_ig_user_id = ? WHERE id = ?').run(igUserId, userId);
    }
    const reviewParam = isReviewEmail(user?.email) ? '&review=en' : '';
    res.redirect(`/index.html?ig_connected=1${reviewParam}`);
  } catch (e) {
    console.error('❌ [INSTAGRAM OAUTH ERROR]', e.message);
    res.redirect('/index.html?ig_error=' + encodeURIComponent(e.message));
  }
});

// Meta側の権限を強制取り消し
// Instagram側のUIで「アクセスを取り消せませんでした」エラーが出るケースを救う
// 複数パターンを試行して、成功したパターンを採用する
async function revokeMetaPermission(igAccount) {
  if (!igAccount?.access_token) {
    return { ok: false, error: 'access_token missing' };
  }
  const base = igApiBase(igAccount);
  const token = igAccount.access_token;

  // 試行する revoke パターン一覧
  // /me/permissions はFB Login向け公式、{ig-user-id}/permissions はIG Graph API想定
  const attempts = [
    { label: '/me/permissions', url: `${base}/me/permissions?access_token=${token}` },
    { label: `/${igAccount.ig_user_id}/permissions`, url: `${base}/${igAccount.ig_user_id}/permissions?access_token=${token}` },
  ];

  const errors = [];
  for (const attempt of attempts) {
    try {
      const res = await fetch(attempt.url, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && (data.success === true || data.success === undefined)) {
        console.log(`✅ [META-REVOKE] @${igAccount.ig_username} (${igAccount.connection_type}) ${attempt.label} 成功`);
        return { ok: true, method: attempt.label };
      }
      const errMsg = data.error?.message || JSON.stringify(data);
      errors.push(`${attempt.label}: ${errMsg}`);
      console.warn(`⚠️ [META-REVOKE] @${igAccount.ig_username} ${attempt.label} 失敗:`, errMsg);
    } catch (e) {
      errors.push(`${attempt.label}: ${e.message}`);
      console.error(`❌ [META-REVOKE] @${igAccount.ig_username} ${attempt.label} 例外:`, e.message);
    }
  }

  return {
    ok: false,
    error: errors.join(' | '),
    note: 'Instagram Direct OAuth は Meta が revoke API を提供していないため、Instagram アプリ側で手動取消が必要な場合があります。'
  };
}

// Instagram連携解除（Meta側も強制取り消し）
app.delete('/auth/instagram/:igUserId', requireAuth, async (req, res) => {
  // 削除前にアカウント情報を取得（Meta側revokeに必要）
  const acc = db.prepare('SELECT * FROM instagram_accounts WHERE user_id = ? AND ig_user_id = ?')
    .get(req.user.id, req.params.igUserId);

  // Meta側の権限を取り消し（失敗してもDB側は続行）
  let metaRevokeResult = null;
  if (acc) {
    metaRevokeResult = await revokeMetaPermission(acc);
  }

  // DBから削除
  db.prepare('DELETE FROM instagram_accounts WHERE user_id = ? AND ig_user_id = ?')
    .run(req.user.id, req.params.igUserId);

  // アクティブIG切り替え
  const user = db.prepare('SELECT active_ig_user_id FROM users WHERE id = ?').get(req.user.id);
  if (user?.active_ig_user_id === req.params.igUserId) {
    const fallback = db.prepare('SELECT ig_user_id FROM instagram_accounts WHERE user_id = ? ORDER BY id ASC LIMIT 1').get(req.user.id);
    db.prepare('UPDATE users SET active_ig_user_id = ? WHERE id = ?').run(fallback?.ig_user_id || '', req.user.id);
  }

  res.json({
    ok: true,
    meta_revoke: metaRevokeResult
  });
});

// 「DBは残しつつ、Meta側の権限だけ取り消す」エンドポイント
// 既存連携で「次回OAuth時に必ず新規許可ダイアログを出したい」場合に使う（審査用録画など）
app.post('/auth/instagram/:igUserId/force-revoke', requireAuth, async (req, res) => {
  const acc = db.prepare('SELECT * FROM instagram_accounts WHERE user_id = ? AND ig_user_id = ?')
    .get(req.user.id, req.params.igUserId);
  if (!acc) return res.status(404).json({ error: 'IGアカウントが見つかりません' });

  const result = await revokeMetaPermission(acc);

  // 取り消し成功したら、DBの access_token も無効化して再連携を促す
  if (result.ok) {
    db.prepare('DELETE FROM instagram_accounts WHERE user_id = ? AND ig_user_id = ?')
      .run(req.user.id, req.params.igUserId);
    const user = db.prepare('SELECT active_ig_user_id FROM users WHERE id = ?').get(req.user.id);
    if (user?.active_ig_user_id === req.params.igUserId) {
      const fallback = db.prepare('SELECT ig_user_id FROM instagram_accounts WHERE user_id = ? ORDER BY id ASC LIMIT 1').get(req.user.id);
      db.prepare('UPDATE users SET active_ig_user_id = ? WHERE id = ?').run(fallback?.ig_user_id || '', req.user.id);
    }
  }

  res.json(result);
});

// アクティブIGアカウントを切り替え
app.patch('/api/me/active-ig', requireAuth, (req, res) => {
  const { ig_user_id } = req.body;
  if (!ig_user_id) return res.status(400).json({ error: 'ig_user_id が必要です' });
  const acc = db.prepare('SELECT * FROM instagram_accounts WHERE user_id = ? AND ig_user_id = ?').get(req.user.id, ig_user_id);
  if (!acc) return res.status(404).json({ error: '該当のIGアカウントが見つかりません' });
  db.prepare('UPDATE users SET active_ig_user_id = ? WHERE id = ?').run(ig_user_id, req.user.id);
  res.json({ ok: true, active_ig_user_id: ig_user_id, ig_username: acc.ig_username });
});

// ════════════════════════════════════════
// 【Meta審査前のつなぎ】Facebook Login 経由のIG連携
// ════════════════════════════════════════
// Meta Developer Portal で「開発者 / テスター」として登録されたユーザーは、
// アプリが審査前でも Facebook OAuth 経由で Instagram Business アカウントを連携できる。
// Meta審査が降りたら本ブロックは丸ごと削除予定。

const FB_GRAPH_VER = 'v21.0';

// IG Graph API のホスト切り替えヘルパー
// - 'facebook'（FB Login経由）: graph.facebook.com（Page Access Tokenで認証）
// - 'instagram'（IG Direct）  : graph.instagram.com（IG User Access Tokenで認証）
function igApiBase(igAccount) {
  return igAccount?.connection_type === 'facebook'
    ? 'https://graph.facebook.com/v21.0'
    : 'https://graph.instagram.com/v21.0';
}

// 複数IGアカウント対応：ユーザーのアクティブなIGアカウントを取得
// 1. users.active_ig_user_id が指定されていればそれを返す
// 2. なければ最初に連携された1つを返す（後方互換）
function getActiveIgAccount(userId) {
  const user = db.prepare('SELECT active_ig_user_id FROM users WHERE id = ?').get(userId);
  if (user?.active_ig_user_id) {
    const acc = db.prepare('SELECT * FROM instagram_accounts WHERE user_id = ? AND ig_user_id = ?')
      .get(userId, user.active_ig_user_id);
    if (acc) return acc;
  }
  return db.prepare('SELECT * FROM instagram_accounts WHERE user_id = ? ORDER BY id ASC LIMIT 1').get(userId);
}

// 特定の ig_user_id のアカウントを取得（投稿時にどのアカウントで投稿するか指定するため）
function getIgAccountByIgUserId(userId, igUserId) {
  if (!igUserId) return null;
  return db.prepare('SELECT * FROM instagram_accounts WHERE user_id = ? AND ig_user_id = ?').get(userId, igUserId);
}

app.get('/auth/facebook', requireAuth, (req, res) => {
  // Facebook Login は「メインのアプリID」を使う。Instagram Direct OAuth で使う
  // 「Instagram App ID」とは別物のことが多いため、優先順を分ける。
  const appId = process.env.FB_APP_ID || process.env.INSTAGRAM_APP_ID;
  const redirectUri = process.env.FB_REDIRECT_URI;
  const configId = process.env.FB_LOGIN_CONFIG_ID; // Facebook Login for Business 用
  if (!appId) return res.status(503).send('FB_APP_ID が設定されていません。.envを確認してください。');
  if (!redirectUri) return res.status(503).send('FB_REDIRECT_URI が設定されていません。.envを確認してください。');

  const state = jwt.sign({ userId: req.user.id }, JWT_SECRET, { expiresIn: '10m' });
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: 'code',
    state
  });

  if (configId) {
    // Facebook Login for Business: config_id を使う（scope は Configuration 側で定義済み）
    params.set('config_id', configId);
  } else {
    // 従来の Facebook Login: scope を直接渡す
    const scope = [
      'pages_show_list',
      'pages_read_engagement',
      'business_management',
      'instagram_basic',
      'instagram_content_publish',
      'instagram_manage_insights',
      'instagram_manage_comments'
    ].join(',');
    params.set('scope', scope);
    params.set('auth_type', 'rerequest');
  }

  const fbUrl = `https://www.facebook.com/${FB_GRAPH_VER}/dialog/oauth?${params}`;
  console.log(`🔵 [FB-OAUTH] User ${req.user.email} redirect → ${fbUrl}`);
  res.redirect(fbUrl);
});

app.get('/auth/facebook/callback', async (req, res) => {
  const { code, state, error, error_description } = req.query;
  if (error) return res.redirect('/index.html?ig_error=' + encodeURIComponent(error_description || error));
  if (!code || !state) return res.redirect('/index.html?ig_error=invalid_callback');

  try {
    const { userId } = jwt.verify(state, JWT_SECRET);
    const fbAppId = process.env.FB_APP_ID || process.env.INSTAGRAM_APP_ID;
    const fbAppSecret = process.env.FB_APP_SECRET || process.env.INSTAGRAM_APP_SECRET;

    // 1. code → 短期 User Access Token
    const tokenUrl = `https://graph.facebook.com/${FB_GRAPH_VER}/oauth/access_token?` + new URLSearchParams({
      client_id: fbAppId,
      client_secret: fbAppSecret,
      redirect_uri: process.env.FB_REDIRECT_URI,
      code
    });
    const tokenRes = await fetch(tokenUrl);
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) throw new Error('短期トークン取得失敗: ' + JSON.stringify(tokenData));

    // 2. 短期 → 長期 User Access Token（60日）
    const longUrl = `https://graph.facebook.com/${FB_GRAPH_VER}/oauth/access_token?` + new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: fbAppId,
      client_secret: fbAppSecret,
      fb_exchange_token: tokenData.access_token
    });
    const longRes = await fetch(longUrl);
    const longData = await longRes.json();
    const longUserToken = longData.access_token || tokenData.access_token;

    // 3. /me/accounts → 管理してるFacebookページ + Page Access Token を取得
    const pagesRes = await fetch(`https://graph.facebook.com/${FB_GRAPH_VER}/me/accounts?fields=id,name,access_token,instagram_business_account&access_token=${longUserToken}`);
    const pagesData = await pagesRes.json();
    if (!pagesData.data) throw new Error('Facebookページ取得失敗: ' + JSON.stringify(pagesData));

    // 4. IG Business Account が紐付いてる**全ての**ページを採用（複数アカウント対応）
    const pagesWithIg = pagesData.data.filter(p => p.instagram_business_account?.id);
    if (pagesWithIg.length === 0) {
      throw new Error('Instagram Businessアカウントが紐付いたFacebookページが見つかりません。FacebookページにInstagramアカウントを接続してから再度お試しください。');
    }

    const savedAccounts = [];
    for (const page of pagesWithIg) {
      const pageId = page.id;
      const pageAccessToken = page.access_token;
      const igBusinessId = page.instagram_business_account.id;

      // 5. IGビジネスアカウント情報取得（username等）
      const igRes = await fetch(`https://graph.facebook.com/${FB_GRAPH_VER}/${igBusinessId}?fields=id,username&access_token=${pageAccessToken}`);
      const igData = await igRes.json();
      if (!igData.id) {
        console.warn(`⚠️ [FB-OAUTH] IGアカウント情報取得失敗 (page_id=${pageId}):`, JSON.stringify(igData));
        continue;
      }
      const igUserId = igData.id.toString();
      const igUsername = igData.username || igUserId;

      // 6. DB保存
      db.prepare(`
        INSERT INTO instagram_accounts (user_id, ig_user_id, ig_username, access_token, token_expires_at, connection_type, fb_page_id)
        VALUES (?, ?, ?, ?, NULL, 'facebook', ?)
        ON CONFLICT(user_id, ig_user_id) DO UPDATE SET
          ig_username      = excluded.ig_username,
          access_token     = excluded.access_token,
          token_expires_at = NULL,
          connection_type  = 'facebook',
          fb_page_id       = excluded.fb_page_id,
          connected_at     = datetime('now')
      `).run(userId, igUserId, igUsername, pageAccessToken, pageId);

      savedAccounts.push({ igUserId, igUsername, pageId });
      console.log(`  ✅ [FB-OAUTH] @${igUsername} 保存 (user_id=${userId}, page_id=${pageId})`);
    }

    if (savedAccounts.length === 0) {
      throw new Error('Instagramビジネスアカウント情報が取得できませんでした。');
    }

    // 7. 初めての連携 or アクティブが未設定なら、最初のアカウントをアクティブに
    const u = db.prepare('SELECT active_ig_user_id FROM users WHERE id = ?').get(userId);
    if (!u?.active_ig_user_id) {
      db.prepare('UPDATE users SET active_ig_user_id = ? WHERE id = ?').run(savedAccounts[0].igUserId, userId);
    }

    console.log(`✅ [FB-OAUTH] ${savedAccounts.length}件のアカウント連携完了 (user_id=${userId})`);
    res.redirect(`/index.html?ig_connected=1&via=facebook&count=${savedAccounts.length}`);
  } catch (e) {
    console.error('❌ [FB OAUTH ERROR]', e.message);
    res.redirect('/index.html?ig_error=' + encodeURIComponent(e.message));
  }
});

// ════════════════════════════════════════
// Gemini API プロキシ（認証必須）
// ════════════════════════════════════════
// ⚠️ 命名についての注意（歴史的経緯）:
//   エンドポイント名は /api/claude だが、中身は Google Gemini を呼んでいる
//   （generativelanguage.googleapis.com / gemini-2.5-flash）。
//   初期にClaude APIで実装→後にGeminiへ切替えた際、フロント全箇所
//   （index.html / x.html の多数の呼び出し）の改修リスクを避けて
//   エンドポイント名だけ据え置いた。実害はないが誤解を招くため、
//   Meta審査が片付き次第 /api/generate 等にリネーム予定
//   （旧 /api/claude はエイリアスとして残し後方互換を保つ方針）。
app.post('/api/claude', requireAuth, async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: '.envにGEMINI_API_KEYが設定されていません' });

  const { model, max_tokens, system, messages } = req.body;
  const geminiModel = model || 'gemini-2.5-flash';
  console.log(`📨 [REQUEST] user=${req.user.email} model=${geminiModel}`);

  let systemInstruction = null;
  if (system) {
    const systemText = Array.isArray(system) ? system.map(s => s.text || s).join('\n') : system;
    systemInstruction = { parts: [{ text: systemText }] };
  }

  const geminiContents = [];
  if (messages?.length > 0) {
    for (const msg of messages) {
      const role = msg.role === 'assistant' ? 'model' : 'user';
      const text = typeof msg.content === 'string' ? msg.content : msg.content.map(c => c.text || '').join('');
      geminiContents.push({ role, parts: [{ text }] });
    }
  }

  const geminiBody = {
    contents: geminiContents,
    generationConfig: { maxOutputTokens: max_tokens || 2048, temperature: 0.7, thinkingConfig: { thinkingBudget: 0 } }
  };
  if (systemInstruction) geminiBody.system_instruction = systemInstruction;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${apiKey}`;
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(geminiBody)
    });
    const geminiData = await response.json();
    if (geminiData.error) {
      console.error(`❌ [API ERROR] ${geminiData.error.code}: ${geminiData.error.message}`);
      return res.status(500).json({ error: geminiData.error.message });
    }
    const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const usage = geminiData.usageMetadata || {};
    console.log(`✅ [SUCCESS] input=${usage.promptTokenCount}t output=${usage.candidatesTokenCount}t`);
    res.json({
      content: [{ type: 'text', text }],
      usage: { input_tokens: usage.promptTokenCount || 0, output_tokens: usage.candidatesTokenCount || 0 }
    });
  } catch (err) {
    console.error('❌ [NETWORK ERROR]', err.message);
    res.status(500).json({ error: 'APIリクエストに失敗しました' });
  }
});

// ════════════════════════════════════════
// プロフィール API（初期カスタマイズ）
// ════════════════════════════════════════

// プロフィール取得
app.get('/api/profile', requireAuth, (req, res) => {
  const profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user.id);
  res.json(profile || {});
});

// プロフィール保存（upsert）
app.put('/api/profile', requireAuth, (req, res) => {
  const { genre, goal, target_demo, target_pain, target_desire, concept, tone, forbidden, themes, differentiation } = req.body;
  db.prepare(`
    INSERT INTO user_profiles (user_id, genre, goal, target_demo, target_pain, target_desire, concept, tone, forbidden, themes, differentiation)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      genre=excluded.genre, goal=excluded.goal, target_demo=excluded.target_demo,
      target_pain=excluded.target_pain, target_desire=excluded.target_desire,
      concept=excluded.concept, tone=excluded.tone, forbidden=excluded.forbidden,
      themes=excluded.themes, differentiation=excluded.differentiation,
      updated_at=datetime('now')
  `).run(req.user.id, genre||'', goal||'', target_demo||'', target_pain||'', target_desire||'', concept||'', tone||'', forbidden||'', themes||'', differentiation||'');
  console.log(`✅ [PROFILE] user=${req.user.email} プロフィール保存`);
  res.json({ ok: true });
});

// ════════════════════════════════════════
// X (Twitter) 機能 API ── 既存IG機能とは完全独立・追加のみ
// 生成はすべて /api/claude（Gemini）を流用。投稿は Web Intent（フロント側）。
// ════════════════════════════════════════

// ── X OAuth 2.0 連携（PKCE） ──
// アプリ全体で Free tier の100 reads/月を共有するため、users/me 呼び出しは
// 「連携時1回 ＋ ユーザーが明示的に更新ボタンを押した時のみ」に限定。
// bio・handle・avatar・フォロワー数はDBにキャッシュして全タブで使い回す。

app.get('/auth/x', requireAuth, (req, res) => {
  const clientId = process.env.X_CLIENT_ID;
  const redirectUri = process.env.X_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    return res.status(503).send('X連携の設定が未完了です（X_CLIENT_ID / X_REDIRECT_URI 未設定）');
  }
  // PKCE: code_verifier をJWTに乗せてcallbackで取り戻す（DB保存不要）
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const state = jwt.sign({ userId: req.user.id, codeVerifier }, JWT_SECRET, { expiresIn: '10m' });
  const scope = 'users.read tweet.read offline.access';
  const url = `https://x.com/i/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scope)}&state=${encodeURIComponent(state)}&code_challenge=${codeChallenge}&code_challenge_method=S256`;
  res.redirect(url);
});

app.get('/auth/x/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.redirect('/x.html?x_error=' + encodeURIComponent(error));
  if (!code || !state) return res.redirect('/x.html?x_error=invalid_callback');
  try {
    const { userId, codeVerifier } = jwt.verify(state, JWT_SECRET);

    // トークン交換（confidential client → Basic auth）
    const basicAuth = Buffer.from(`${process.env.X_CLIENT_ID}:${process.env.X_CLIENT_SECRET}`).toString('base64');
    const tokenRes = await fetch('https://api.x.com/2/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${basicAuth}`
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: process.env.X_REDIRECT_URI,
        code_verifier: codeVerifier,
        client_id: process.env.X_CLIENT_ID
      })
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      throw new Error('トークン取得失敗: ' + JSON.stringify(tokenData));
    }

    // ユーザー情報取得（このAPI呼び出しがFree tierの読み取り枠を1消費）
    const meRes = await fetch('https://api.x.com/2/users/me?user.fields=name,username,description,profile_image_url,public_metrics', {
      headers: { 'Authorization': `Bearer ${tokenData.access_token}` }
    });
    const meData = await meRes.json();
    if (!meData.data) throw new Error('ユーザー情報取得失敗: ' + JSON.stringify(meData));
    const u = meData.data;
    const followers = u.public_metrics?.followers_count || 0;
    const following = u.public_metrics?.following_count || 0;
    const expiresAt = tokenData.expires_in
      ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
      : null;

    db.prepare(`
      INSERT INTO x_accounts (user_id, x_user_id, handle, name, bio, avatar_url, followers_count, following_count, access_token, refresh_token, token_expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        x_user_id        = excluded.x_user_id,
        handle           = excluded.handle,
        name             = excluded.name,
        bio              = excluded.bio,
        avatar_url       = excluded.avatar_url,
        followers_count  = excluded.followers_count,
        following_count  = excluded.following_count,
        access_token     = excluded.access_token,
        refresh_token    = excluded.refresh_token,
        token_expires_at = excluded.token_expires_at,
        connected_at     = datetime('now')
    `).run(userId, u.id, u.username, u.name||'', u.description||'', u.profile_image_url||'', followers, following, tokenData.access_token, tokenData.refresh_token||'', expiresAt);

    // x_profiles の handle は常に連携中のアカウントに同期（別アカウントに切替えた時に
    // 前のhandleが残らないように上書き）。bio は戦略の手入力を尊重して未設定時のみ埋める。
    const xp = db.prepare('SELECT handle, bio FROM x_profiles WHERE user_id = ?').get(userId);
    if (!xp) {
      db.prepare('INSERT INTO x_profiles (user_id, handle, bio) VALUES (?, ?, ?)').run(userId, u.username, u.description||'');
    } else {
      db.prepare('UPDATE x_profiles SET handle = ? WHERE user_id = ?').run(u.username, userId);
      if (!xp.bio && u.description) db.prepare('UPDATE x_profiles SET bio = ? WHERE user_id = ?').run(u.description, userId);
    }

    console.log(`✅ [X] @${u.username} 連携完了 (user_id=${userId})`);
    res.redirect('/x.html?x_connected=1');
  } catch (e) {
    console.error('❌ [X OAUTH ERROR]', e.message);
    res.redirect('/x.html?x_error=' + encodeURIComponent(e.message));
  }
});

// 連携状態取得
app.get('/api/x/account', requireAuth, (req, res) => {
  const acc = db.prepare(
    'SELECT x_user_id, handle, name, bio, avatar_url, followers_count, following_count, connected_at, token_expires_at FROM x_accounts WHERE user_id = ?'
  ).get(req.user.id);
  res.json(acc || {});
});

// 連携解除
app.delete('/auth/x', requireAuth, (req, res) => {
  db.prepare('DELETE FROM x_accounts WHERE user_id = ?').run(req.user.id);
  // プレビュー等に残らないよう x_profiles の handle もクリア（bio/strategy は残す）
  db.prepare("UPDATE x_profiles SET handle = '' WHERE user_id = ?").run(req.user.id);
  res.json({ ok: true });
});

// アクセストークンを必要に応じてリフレッシュ
async function refreshXTokenIfNeeded(acc) {
  if (!acc?.refresh_token || !acc?.token_expires_at) return acc;
  const expiresAt = new Date(acc.token_expires_at).getTime();
  // 期限まで5分以下ならリフレッシュ
  if (expiresAt - Date.now() > 5 * 60 * 1000) return acc;
  const basicAuth = Buffer.from(`${process.env.X_CLIENT_ID}:${process.env.X_CLIENT_SECRET}`).toString('base64');
  const r = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: acc.refresh_token,
      client_id: process.env.X_CLIENT_ID
    })
  });
  const d = await r.json();
  if (!d.access_token) throw new Error('Xトークン更新失敗: ' + JSON.stringify(d));
  const newExpiresAt = d.expires_in ? new Date(Date.now() + d.expires_in * 1000).toISOString() : null;
  db.prepare('UPDATE x_accounts SET access_token=?, refresh_token=?, token_expires_at=? WHERE user_id=?')
    .run(d.access_token, d.refresh_token || acc.refresh_token, newExpiresAt, acc.user_id);
  return { ...acc, access_token: d.access_token, refresh_token: d.refresh_token || acc.refresh_token, token_expires_at: newExpiresAt };
}

// プロフィール更新（ユーザーが明示的にボタンを押した時だけ）
app.post('/api/x/account/refresh', requireAuth, async (req, res) => {
  let acc = db.prepare('SELECT * FROM x_accounts WHERE user_id = ?').get(req.user.id);
  if (!acc) return res.status(404).json({ error: '未連携です' });
  try {
    acc = await refreshXTokenIfNeeded(acc);
    const meRes = await fetch('https://api.x.com/2/users/me?user.fields=name,username,description,profile_image_url,public_metrics', {
      headers: { 'Authorization': `Bearer ${acc.access_token}` }
    });
    const d = await meRes.json();
    if (!d.data) throw new Error('取得失敗: ' + JSON.stringify(d));
    const u = d.data;
    db.prepare('UPDATE x_accounts SET handle=?, name=?, bio=?, avatar_url=?, followers_count=?, following_count=? WHERE user_id=?')
      .run(u.username, u.name||'', u.description||'', u.profile_image_url||'',
           u.public_metrics?.followers_count||0, u.public_metrics?.following_count||0, req.user.id);
    res.json({ ok: true, handle: u.username, bio: u.description||'', followers_count: u.public_metrics?.followers_count||0 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── X プロフィール（初期設定） ──
app.get('/api/x/profile', requireAuth, (req, res) => {
  const p = db.prepare('SELECT * FROM x_profiles WHERE user_id = ?').get(req.user.id);
  res.json(p || {});
});
app.put('/api/x/profile', requireAuth, (req, res) => {
  const { handle, genre, goal, target, concept, tone, forbidden, themes, bio, strategy_json } = req.body;
  db.prepare(`
    INSERT INTO x_profiles (user_id, handle, genre, goal, target, concept, tone, forbidden, themes, bio, strategy_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      handle=excluded.handle, genre=excluded.genre, goal=excluded.goal, target=excluded.target,
      concept=excluded.concept, tone=excluded.tone, forbidden=excluded.forbidden,
      themes=excluded.themes, bio=excluded.bio, strategy_json=excluded.strategy_json, updated_at=datetime('now')
  `).run(req.user.id, handle||'', genre||'', goal||'', target||'', concept||'', tone||'', forbidden||'', themes||'', bio||'', strategy_json||'');
  res.json({ ok: true });
});

// ── X 投稿（生成結果の保存・予約・スレッド） ──
app.get('/api/x/posts', requireAuth, (req, res) => {
  const rows = db.prepare(
    'SELECT id, kind, title, body, thread_json, scheduled_at, status, tweet_url, created_at FROM x_posts WHERE user_id = ? ORDER BY COALESCE(scheduled_at, created_at) DESC'
  ).all(req.user.id);
  res.json(rows);
});
app.post('/api/x/posts', requireAuth, (req, res) => {
  const { kind, title, body, thread_json, scheduled_at } = req.body;
  if (!body && !thread_json) return res.status(400).json({ error: '本文かスレッドが必要です' });
  const k = ['post','thread','reply','quote'].includes(kind) ? kind : 'post';
  const r = db.prepare(
    'INSERT INTO x_posts (user_id, kind, title, body, thread_json, scheduled_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(req.user.id, k, title||'', body||'', thread_json||'', scheduled_at||null, scheduled_at ? 'scheduled' : 'draft');
  res.json({ ok: true, id: r.lastInsertRowid });
});
app.put('/api/x/posts/:id', requireAuth, (req, res) => {
  const { title, body, thread_json, scheduled_at, status, tweet_url } = req.body;
  const st = ['draft','scheduled','posted'].includes(status) ? status : undefined;
  if (st) {
    db.prepare('UPDATE x_posts SET title=?, body=?, thread_json=?, scheduled_at=?, status=?, tweet_url=? WHERE id=? AND user_id=?')
      .run(title||'', body||'', thread_json||'', scheduled_at||null, st, tweet_url||'', req.params.id, req.user.id);
  } else {
    db.prepare('UPDATE x_posts SET title=?, body=?, thread_json=?, scheduled_at=?, tweet_url=? WHERE id=? AND user_id=?')
      .run(title||'', body||'', thread_json||'', scheduled_at||null, tweet_url||'', req.params.id, req.user.id);
  }
  res.json({ ok: true });
});
// 「Xに投稿しましたか？はい」で手動ステータス更新
app.patch('/api/x/posts/:id/mark-posted', requireAuth, (req, res) => {
  db.prepare(`UPDATE x_posts SET status='posted', tweet_url=? WHERE id=? AND user_id=?`)
    .run(req.body.tweet_url || '', req.params.id, req.user.id);
  res.json({ ok: true });
});
app.delete('/api/x/posts/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM x_posts WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ── X インサイト（更新ボタン方式・RapidAPIスクレイピング） ──
// 自分のツイートの views/likes/RT を取得。MOCK_MODE中はダミー返却。
// MOCK_MODE は環境変数で切替（X_INSIGHTS_MOCK_MODE=false で本番化）。
// 未設定なら true（モック）として安全側に倒す。
const X_INSIGHTS_MOCK_MODE = process.env.X_INSIGHTS_MOCK_MODE !== 'false';

// レスポンスから対象キーを深く探す（GraphQLそのまま返すAPIにも対応）
function deepFindStat(obj, keys, depth = 0) {
  if (obj === null || obj === undefined || depth > 10) return undefined;
  if (typeof obj !== 'object') return undefined;
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, k)) {
      const v = obj[k];
      if (v && typeof v === 'object') {
        // ext_views.count のようなネスト形
        if (v.count !== undefined && v.count !== null) return v.count;
      } else if (v !== null && v !== undefined && v !== '') {
        return v;
      }
    }
  }
  for (const v of Object.values(obj)) {
    const r = deepFindStat(v, keys, depth + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

async function fetchXTweetStats(tweetUrlOrId) {
  // RapidAPI の Twitterスクレイパー経由でツイート統計を取得。
  // API毎にパスやレスポンス構造が違うため、X_SCRAPER_PATH でパステンプレートを上書き可能。
  // 例: twitter241 → /tweet?pid={id}（デフォルト）
  //     twitter-api45 → /tweet.php?id={id}
  //     twttrapi → /get-tweet?tweet_id={id}
  const apiKey = process.env.RAPIDAPI_KEY;
  const host = process.env.X_SCRAPER_HOST;
  if (!apiKey || !host) throw new Error('RAPIDAPI_KEY / X_SCRAPER_HOST が未設定です');
  const id = (String(tweetUrlOrId).match(/status\/(\d+)/) || [])[1] || tweetUrlOrId;
  const pathTpl = process.env.X_SCRAPER_PATH || '/tweet?pid={id}';
  const url = `https://${host}${pathTpl.replace('{id}', encodeURIComponent(id))}`;
  const r = await fetch(url, { headers: { 'x-rapidapi-host': host, 'x-rapidapi-key': apiKey } });
  const d = await r.json();
  if (!r.ok) {
    const msg = d?.message || d?.error || ('HTTP ' + r.status);
    console.error('[X STATS] error:', msg, 'response sample:', JSON.stringify(d).slice(0, 300));
    throw new Error('X stats取得失敗: ' + msg);
  }
  const num = v => parseInt(String(v ?? '0').replace(/[^\d]/g, ''), 10) || 0;
  const result = {
    views: num(deepFindStat(d, ['views_count', 'view_count', 'viewCount', 'views', 'ext_views'])),
    likes: num(deepFindStat(d, ['favorite_count', 'favoriteCount', 'favorites', 'likes', 'like_count', 'likeCount'])),
    retweets: num(deepFindStat(d, ['retweet_count', 'retweetCount', 'retweets'])),
    replies: num(deepFindStat(d, ['reply_count', 'replyCount', 'replies'])),
    quotes: num(deepFindStat(d, ['quote_count', 'quoteCount', 'quotes'])),
    bookmarks: num(deepFindStat(d, ['bookmark_count', 'bookmarkCount', 'bookmarks']))
  };
  // 全ゼロ＝レスポンス構造が想定外。初回トラブルシュート用にログを残す。
  if (!result.views && !result.likes && !result.retweets) {
    console.warn('[X STATS] all-zero result. Response root keys:', Object.keys(d || {}).join(','));
  }
  return result;
}

function genMockXStats(seedStr) {
  let seed = 0; for (const ch of String(seedStr)) seed = (seed * 31 + ch.charCodeAt(0)) % 100000;
  const rnd = m => Math.floor((seed * m) % 900) + 100 + Math.floor(Math.random() * 200);
  const views = 4000 + rnd(7);
  return {
    views,
    likes: Math.floor(views * 0.03 + rnd(2) % 60),
    retweets: Math.floor(views * 0.006 + rnd(3) % 15),
    replies: Math.floor(views * 0.004 + rnd(4) % 10),
    quotes: Math.floor(views * 0.002),
    bookmarks: Math.floor(views * 0.01)
  };
}

// 更新ボタン：URL（または最近の保存ポスト）の統計を取得してキャッシュ
app.post('/api/x/insights/refresh', requireAuth, async (req, res) => {
  const { tweet_url, body } = req.body;
  if (!tweet_url) return res.status(400).json({ error: 'ツイートURLが必要です' });
  const tweetId = (String(tweet_url).match(/status\/(\d+)/) || [])[1] || tweet_url;
  try {
    let stats, isMock = 0;
    if (X_INSIGHTS_MOCK_MODE || !process.env.RAPIDAPI_KEY || !process.env.X_SCRAPER_HOST) {
      stats = genMockXStats(tweetId); isMock = 1;
    } else {
      stats = await fetchXTweetStats(tweet_url);
    }
    db.prepare(`
      INSERT INTO x_insights (user_id, tweet_id, tweet_url, body, views, likes, retweets, replies, quotes, bookmarks, is_mock, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, tweet_id) DO UPDATE SET
        tweet_url=excluded.tweet_url, body=excluded.body, views=excluded.views, likes=excluded.likes,
        retweets=excluded.retweets, replies=excluded.replies, quotes=excluded.quotes,
        bookmarks=excluded.bookmarks, is_mock=excluded.is_mock, fetched_at=excluded.fetched_at
    `).run(req.user.id, tweetId, tweet_url, body||'', stats.views, stats.likes, stats.retweets, stats.replies, stats.quotes, stats.bookmarks, isMock);
    const row = db.prepare('SELECT * FROM x_insights WHERE user_id=? AND tweet_id=?').get(req.user.id, tweetId);
    res.json({ ok: true, insight: row });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.get('/api/x/insights', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM x_insights WHERE user_id=? ORDER BY fetched_at DESC LIMIT 50').all(req.user.id);
  res.json(rows);
});

// 連携済みXアカウントから自分のタイムラインを一括取得（twitter-api45 の timeline.php）
// 1リクエストで20件前後のツイートと views/likes/RT/replies/quotes/bookmarks を取得。
app.post('/api/x/insights/refresh-mine', requireAuth, async (req, res) => {
  const acc = db.prepare('SELECT handle FROM x_accounts WHERE user_id=?').get(req.user.id);
  if (!acc?.handle) return res.status(400).json({ error: 'X未連携です。左下から「Xと連携」してください。' });
  if (X_INSIGHTS_MOCK_MODE || !process.env.RAPIDAPI_KEY || !process.env.X_SCRAPER_HOST) {
    return res.status(400).json({ error: 'RapidAPI未設定です（モックモード中）。.env を確認してください。' });
  }
  const apiKey = process.env.RAPIDAPI_KEY;
  const host = process.env.X_SCRAPER_HOST;
  // timeline 用のパスを別途上書きできるように。デフォルトは twitter-api45 仕様。
  const pathTpl = process.env.X_SCRAPER_TIMELINE_PATH || '/timeline.php?screenname={handle}';
  const url = `https://${host}${pathTpl.replace('{handle}', encodeURIComponent(acc.handle))}`;
  try {
    const r = await fetch(url, { headers: { 'x-rapidapi-host': host, 'x-rapidapi-key': apiKey } });
    const d = await r.json();
    if (!r.ok) throw new Error(d.message || d.error || ('HTTP ' + r.status));

    const num = v => parseInt(String(v ?? '0').replace(/[^\d]/g, ''), 10) || 0;
    const tweets = [];
    if (d.pinned && d.pinned.tweet_id) tweets.push(d.pinned);
    if (Array.isArray(d.timeline)) tweets.push(...d.timeline);

    const stmt = db.prepare(`
      INSERT INTO x_insights (user_id, tweet_id, tweet_url, body, views, likes, retweets, replies, quotes, bookmarks, is_mock, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'))
      ON CONFLICT(user_id, tweet_id) DO UPDATE SET
        tweet_url=excluded.tweet_url, body=excluded.body, views=excluded.views, likes=excluded.likes,
        retweets=excluded.retweets, replies=excluded.replies, quotes=excluded.quotes,
        bookmarks=excluded.bookmarks, is_mock=0, fetched_at=excluded.fetched_at
    `);
    let saved = 0, skipped = 0;
    for (const t of tweets) {
      const text = String(t.text || '');
      // 純粋なRT（本人の発信ではない）はスキップ
      if (text.startsWith('RT @')) { skipped++; continue; }
      const tweetId = String(t.tweet_id || '');
      if (!tweetId) { skipped++; continue; }
      const screenName = t.author?.screen_name || acc.handle;
      const tweetUrl = `https://x.com/${screenName}/status/${tweetId}`;
      stmt.run(
        req.user.id, tweetId, tweetUrl, text.slice(0, 500),
        num(t.views), num(t.favorites), num(t.retweets), num(t.replies), num(t.quotes), num(t.bookmarks)
      );
      saved++;
    }
    console.log(`[X TIMELINE] @${acc.handle} 取得: saved=${saved} skipped(RT)=${skipped}`);
    res.json({ ok: true, saved, skipped, total: tweets.length });
  } catch (e) {
    console.error('[X TIMELINE ERROR]', e.message);
    res.status(500).json({ error: e.message });
  }
});
app.get('/api/x/insights/status', requireAuth, (req, res) => {
  const ready = !X_INSIGHTS_MOCK_MODE && !!process.env.RAPIDAPI_KEY && !!process.env.X_SCRAPER_HOST;
  res.json({
    mock_mode: !ready,
    rapidapi_configured: !!process.env.RAPIDAPI_KEY,
    scraper_configured: !!process.env.X_SCRAPER_HOST,
    scraper_host: process.env.X_SCRAPER_HOST || ''
  });
});

// ════════════════════════════════════════
// キャプション保存 API
// ════════════════════════════════════════

// 一覧取得
app.get('/api/captions', requireAuth, (req, res) => {
  const rows = db.prepare(
    'SELECT id, title, caption, hashtags, created_at FROM saved_captions WHERE user_id = ? ORDER BY created_at DESC'
  ).all(req.user.id);
  res.json(rows);
});

// 保存
app.post('/api/captions', requireAuth, (req, res) => {
  const { title, caption, hashtags } = req.body;
  if (!caption) return res.status(400).json({ error: 'captionは必須です' });
  const result = db.prepare(
    'INSERT INTO saved_captions (user_id, title, caption, hashtags) VALUES (?, ?, ?, ?)'
  ).run(req.user.id, title || '', caption, hashtags || '');
  res.json({ ok: true, id: result.lastInsertRowid });
});

// 削除
app.delete('/api/captions/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM saved_captions WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ════════════════════════════════════════
// スケジュール投稿 API
// ════════════════════════════════════════

// 一覧取得
app.get('/api/posts', requireAuth, (req, res) => {
  const rows = db.prepare(
    'SELECT id, title, caption, hashtags, scheduled_at, status, image_url, source, retry_count, last_error, last_attempt_at, first_comment, ig_user_id, created_at FROM scheduled_posts WHERE user_id = ? ORDER BY COALESCE(scheduled_at, created_at) ASC'
  ).all(req.user.id);
  res.json(rows);
});

// 作成
app.post('/api/posts', requireAuth, (req, res) => {
  const { title, caption, hashtags, scheduled_at, image_url, source, first_comment, ig_user_id } = req.body;
  if (!caption) return res.status(400).json({ error: 'captionは必須です' });
  const src = ['caption', 'copywriting', 'reel'].includes(source) ? source : 'caption';
  // 紐付け先IGアカウント: body 指定がなければアクティブを採用
  const activeAcc = ig_user_id ? null : getActiveIgAccount(req.user.id);
  const targetIgUserId = ig_user_id || activeAcc?.ig_user_id || '';
  const result = db.prepare(
    'INSERT INTO scheduled_posts (user_id, ig_user_id, title, caption, hashtags, scheduled_at, status, image_url, source, first_comment) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(req.user.id, targetIgUserId, title || '', caption, hashtags || '', scheduled_at || null, scheduled_at ? 'scheduled' : 'draft', image_url || '', src, first_comment || '');
  res.json({ ok: true, id: result.lastInsertRowid });
});

// 更新
app.put('/api/posts/:id', requireAuth, (req, res) => {
  const { title, caption, hashtags, scheduled_at, status, image_url, source, first_comment } = req.body;
  const src = ['caption', 'copywriting', 'reel'].includes(source) ? source : undefined;
  // sourceが渡された場合のみ更新、なければ現状維持
  if (src) {
    db.prepare(
      'UPDATE scheduled_posts SET title=?, caption=?, hashtags=?, scheduled_at=?, status=?, image_url=?, source=?, first_comment=? WHERE id=? AND user_id=?'
    ).run(title || '', caption || '', hashtags || '', scheduled_at || null, status || 'draft', image_url || '', src, first_comment || '', req.params.id, req.user.id);
  } else {
    db.prepare(
      'UPDATE scheduled_posts SET title=?, caption=?, hashtags=?, scheduled_at=?, status=?, image_url=?, first_comment=? WHERE id=? AND user_id=?'
    ).run(title || '', caption || '', hashtags || '', scheduled_at || null, status || 'draft', image_url || '', first_comment || '', req.params.id, req.user.id);
  }
  res.json({ ok: true });
});

// 削除
app.delete('/api/posts/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM scheduled_posts WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ════════════════════════════════════════
// 【アーカイブ済み】料金プラン（P4）
// ════════════════════════════════════════
// pricing.html は archive/phase3/ に退避済み。UI からの導線も削除。
// users.plan カラム / API エンドポイントは管理画面のプラン管理目的で残してある。
// 公開復活は archive/phase3/README.md を参照。
const PLAN_LIMITS = {
  free: { monthly_posts: 10, hashtag_sets: 3, multi_account: false },
  pro:  { monthly_posts: Infinity, hashtag_sets: Infinity, multi_account: true }
};

function getUserPlan(userId) {
  const u = db.prepare('SELECT plan FROM users WHERE id = ?').get(userId);
  return u?.plan || 'free';
}

app.get('/api/me/plan', requireAuth, (req, res) => {
  const plan = getUserPlan(req.user.id);
  const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
  // 今月の投稿済み数
  const jstNow = new Date(Date.now() + 9 * 3600 * 1000);
  const monthStart = `${jstNow.getUTCFullYear()}-${String(jstNow.getUTCMonth() + 1).padStart(2,'0')}-01`;
  const usedThisMonth = db.prepare(`
    SELECT COUNT(*) AS c FROM scheduled_posts
    WHERE user_id = ? AND status='posted'
      AND COALESCE(last_attempt_at, scheduled_at, created_at) >= ?
  `).get(req.user.id, monthStart).c;
  res.json({
    ok: true,
    plan,
    limits: {
      monthly_posts: limits.monthly_posts === Infinity ? null : limits.monthly_posts,
      hashtag_sets: limits.hashtag_sets === Infinity ? null : limits.hashtag_sets,
      multi_account: limits.multi_account
    },
    usage: { posts_this_month: usedThisMonth }
  });
});

// 管理者用：プラン変更
app.patch('/api/admin/users/:id/plan', requireAdmin, (req, res) => {
  const { plan } = req.body;
  if (!['free', 'pro'].includes(plan)) return res.status(400).json({ error: '不正なプラン名' });
  db.prepare(`UPDATE users SET plan = ?, plan_started_at = datetime('now') WHERE id = ?`).run(plan, req.params.id);
  res.json({ ok: true });
});

// ════════════════════════════════════════
// ユーザー側 使用統計 API（P5）
// ════════════════════════════════════════
app.get('/api/me/stats', requireAuth, (req, res) => {
  const uid = req.user.id;

  const total = db.prepare('SELECT COUNT(*) AS c FROM scheduled_posts WHERE user_id = ?').get(uid).c;
  const posted = db.prepare(`SELECT COUNT(*) AS c FROM scheduled_posts WHERE user_id = ? AND status='posted'`).get(uid).c;
  const scheduled = db.prepare(`SELECT COUNT(*) AS c FROM scheduled_posts WHERE user_id = ? AND status='scheduled'`).get(uid).c;
  const drafts = db.prepare(`SELECT COUNT(*) AS c FROM scheduled_posts WHERE user_id = ? AND status='draft'`).get(uid).c;
  const failed = db.prepare(`SELECT COUNT(*) AS c FROM scheduled_posts WHERE user_id = ? AND status='failed'`).get(uid).c;

  // 今月の投稿済み数（JST）
  const jstNow = new Date(Date.now() + 9 * 3600 * 1000);
  const monthStart = `${jstNow.getUTCFullYear()}-${String(jstNow.getUTCMonth() + 1).padStart(2,'0')}-01`;
  const postedThisMonth = db.prepare(`
    SELECT COUNT(*) AS c FROM scheduled_posts
    WHERE user_id = ? AND status='posted'
      AND COALESCE(last_attempt_at, scheduled_at, created_at) >= ?
  `).get(uid, monthStart).c;

  // 連続投稿日数（直近で連続して posted がある日数）
  const recentDates = db.prepare(`
    SELECT DISTINCT substr(COALESCE(last_attempt_at, scheduled_at, created_at), 1, 10) AS d
    FROM scheduled_posts
    WHERE user_id = ? AND status='posted'
    ORDER BY d DESC
    LIMIT 60
  `).all(uid).map(r => r.d);
  let streak = 0;
  if (recentDates.length > 0) {
    const todayKey = jstNow.toISOString().slice(0, 10);
    const yesterdayKey = new Date(jstNow.getTime() - 86400000).toISOString().slice(0, 10);
    // 今日 or 昨日からスタート
    let cursor = recentDates[0] === todayKey ? todayKey : (recentDates[0] === yesterdayKey ? yesterdayKey : null);
    if (cursor) {
      for (const d of recentDates) {
        if (d === cursor) {
          streak++;
          const prev = new Date(cursor + 'T00:00:00Z');
          prev.setUTCDate(prev.getUTCDate() - 1);
          cursor = prev.toISOString().slice(0, 10);
        } else if (d < cursor) {
          break;
        }
      }
    }
  }

  // ハッシュタグセット数
  const hashtagSetCount = db.prepare('SELECT COUNT(*) AS c FROM hashtag_sets WHERE user_id = ?').get(uid).c;

  // インサイト平均（直近30日の posted）
  const insightAgg = db.prepare(`
    SELECT
      AVG(pi.reach) AS avg_reach,
      AVG(pi.likes) AS avg_likes,
      AVG(pi.saved) AS avg_saved,
      AVG(CAST(pi.likes + pi.comments + pi.saved AS REAL) / NULLIF(pi.reach, 0) * 100) AS avg_engagement,
      COUNT(*) AS sample_size
    FROM post_insights pi
    JOIN scheduled_posts sp ON sp.id = pi.post_id
    WHERE sp.user_id = ?
      AND sp.last_attempt_at >= datetime('now', '-30 days')
  `).get(uid);

  res.json({
    ok: true,
    stats: {
      total, posted, scheduled, drafts, failed,
      posted_this_month: postedThisMonth,
      streak,
      hashtag_set_count: hashtagSetCount,
      avg_reach: Math.round(insightAgg.avg_reach || 0),
      avg_likes: Math.round(insightAgg.avg_likes || 0),
      avg_saved: Math.round(insightAgg.avg_saved || 0),
      avg_engagement: insightAgg.avg_engagement ? Number(insightAgg.avg_engagement).toFixed(1) : '0.0',
      insight_sample_size: insightAgg.sample_size || 0
    }
  });
});

// ════════════════════════════════════════
// 投稿インサイト API（J）
// ════════════════════════════════════════
// NOTE: Meta の instagram_manage_insights 権限が承認されるまでは
// モックデータを返す。承認後にこの関数だけ Meta API 呼び出しに置き換える。
const INSIGHTS_MOCK_MODE = true; // ← 承認後に false に切り替え

async function fetchInsightsFromMeta(igPostId, accessToken, igAccount) {
  const base = igApiBase(igAccount);
  const url = `${base}/${igPostId}/insights?metric=impressions,reach,saved,likes,comments,shares,profile_visits,follows&access_token=${accessToken}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok || !data.data) throw new Error(data.error?.message || 'インサイト取得失敗');
  const out = {};
  data.data.forEach(m => { out[m.name] = m.values?.[0]?.value || 0; });
  return out;
}

function generateMockInsights(postId) {
  // 投稿ID（=安定したシード）から擬似乱数を生成
  const seed = (postId * 1000003) % 100000;
  const rand = (mul) => Math.floor((seed * mul) % 1000) + Math.floor(Math.random() * 200);
  const reach = 800 + rand(7);
  const impressions = Math.floor(reach * (1.3 + (rand(11) % 100) / 100));
  const likes = Math.floor(reach * 0.04 + rand(3));
  const saved = Math.floor(reach * 0.018 + rand(5));
  const comments = Math.floor(reach * 0.008 + rand(2) % 10);
  const shares = Math.floor(reach * 0.005);
  return {
    impressions, reach, saved, likes, comments, shares,
    profile_visits: Math.floor(reach * 0.02),
    follows: Math.floor(reach * 0.003)
  };
}

app.get('/api/posts/:id/insights', requireAuth, async (req, res) => {
  const post = db.prepare('SELECT * FROM scheduled_posts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!post) return res.status(404).json({ error: '投稿が見つかりません' });
  if (post.status !== 'posted') return res.status(400).json({ error: '投稿済みの投稿のみインサイト取得できます' });

  // キャッシュ確認（24時間以内）
  const cached = db.prepare('SELECT * FROM post_insights WHERE post_id = ?').get(post.id);
  if (cached) {
    const fetchedAt = new Date(cached.fetched_at.replace(' ', 'T') + 'Z');
    if (Date.now() - fetchedAt.getTime() < 24 * 3600 * 1000) {
      return res.json({ ok: true, insights: cached, cached: true });
    }
  }

  try {
    let insights;
    if (INSIGHTS_MOCK_MODE || !post.ig_post_id) {
      insights = generateMockInsights(post.id);
      insights.is_mock = 1;
    } else {
      // 投稿に紐付いた IG アカウントを優先、なければアクティブ
      const igAccount = getIgAccountByIgUserId(req.user.id, post.ig_user_id) || getActiveIgAccount(req.user.id);
      if (!igAccount) return res.status(400).json({ error: 'Instagram連携が必要です' });
      insights = await fetchInsightsFromMeta(post.ig_post_id, igAccount.access_token, igAccount);
      insights.is_mock = 0;
    }
    // upsert
    db.prepare(`
      INSERT INTO post_insights (post_id, impressions, reach, saved, likes, comments, shares, profile_visits, follows, is_mock, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(post_id) DO UPDATE SET
        impressions=excluded.impressions, reach=excluded.reach, saved=excluded.saved,
        likes=excluded.likes, comments=excluded.comments, shares=excluded.shares,
        profile_visits=excluded.profile_visits, follows=excluded.follows,
        is_mock=excluded.is_mock, fetched_at=excluded.fetched_at
    `).run(post.id,
      insights.impressions || 0, insights.reach || 0, insights.saved || 0,
      insights.likes || 0, insights.comments || 0, insights.shares || 0,
      insights.profile_visits || 0, insights.follows || 0, insights.is_mock || 0);
    const fresh = db.prepare('SELECT * FROM post_insights WHERE post_id = ?').get(post.id);
    res.json({ ok: true, insights: fresh, cached: false });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ════════════════════════════════════════
// ハッシュタグセット API（G）
// ════════════════════════════════════════
app.get('/api/hashtag-sets', requireAuth, (req, res) => {
  const sets = db.prepare('SELECT * FROM hashtag_sets WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  res.json(sets);
});

app.post('/api/hashtag-sets', requireAuth, (req, res) => {
  const { name, hashtags } = req.body;
  if (!name?.trim() || !hashtags?.trim()) return res.status(400).json({ error: '名前とハッシュタグは必須です' });
  const r = db.prepare('INSERT INTO hashtag_sets (user_id, name, hashtags) VALUES (?, ?, ?)')
    .run(req.user.id, name.trim(), hashtags.trim());
  res.json({ ok: true, id: r.lastInsertRowid });
});

app.put('/api/hashtag-sets/:id', requireAuth, (req, res) => {
  const { name, hashtags } = req.body;
  db.prepare('UPDATE hashtag_sets SET name = ?, hashtags = ? WHERE id = ? AND user_id = ?')
    .run(name?.trim() ?? '', hashtags?.trim() ?? '', req.params.id, req.user.id);
  res.json({ ok: true });
});

app.delete('/api/hashtag-sets/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM hashtag_sets WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ════════════════════════════════════════
// ハッシュタグ分析 API（RapidAPI プロキシ）
// ════════════════════════════════════════
app.get('/api/hashtag', requireAuth, async (req, res) => {
  const apiKey = process.env.RAPIDAPI_KEY;
  if (!apiKey) return res.status(500).json({ error: '.envにRAPIDAPI_KEYが設定されていません' });

  const tag = (req.query.tag || '').replace(/^#/, '');
  if (!tag) return res.status(400).json({ error: 'tagパラメータが必要です' });

  const count = Math.min(parseInt(req.query.count) || 20, 50);

  try {
    const url = `https://instagram-scraper-20251.p.rapidapi.com/hashtagposts/?keyword=${encodeURIComponent(tag)}&count=${count}`;
    const response = await fetch(url, {
      headers: {
        'x-rapidapi-host': 'instagram-scraper-20251.p.rapidapi.com',
        'x-rapidapi-key': apiKey
      }
    });
    const data = await response.json();
    console.log(`🔍 [HASHTAG] #${tag} count=${count} status=${response.status}`);
    res.json(data);
  } catch (err) {
    console.error('❌ [HASHTAG ERROR]', err.message);
    res.status(500).json({ error: 'ハッシュタグ取得に失敗しました' });
  }
});

// ════════════════════════════════════════
// 画像アップロード API（imgbb経由で公開URL取得・複数対応）
// ════════════════════════════════════════
async function uploadToCloud(filePath) {
  // JPEGに変換（HEIC・WebP・PNG等すべて対応）
  const jpegPath = filePath + '.jpg';
  await sharp(filePath).jpeg({ quality: 90 }).toFile(jpegPath);
  fs.unlink(filePath, () => {});

  // Cloudinaryにアップロード
  const result = await cloudinary.uploader.upload(jpegPath, {
    resource_type: 'image',
    folder: 'willgram'
  });
  fs.unlink(jpegPath, () => {});

  return result.secure_url;
}

app.post('/api/upload', requireAuth, upload.array('images', 10), async (req, res) => {
  const files = req.files?.length ? req.files : (req.file ? [req.file] : []);
  if (!files.length) return res.status(400).json({ error: '画像ファイルが必要です' });
  try {
    const urls = await Promise.all(files.map(f => uploadToCloud(f.path)));
    urls.forEach(u => console.log(`📸 [UPLOAD] → ${u}`));
    res.json({ ok: true, urls, url: urls[0] });
  } catch (e) {
    console.error('❌ [UPLOAD ERROR]', e.message);
    res.status(500).json({ error: '画像のアップロードに失敗しました: ' + e.message });
  }
});

// ════════════════════════════════════════
// AI画像生成 API（Gemini 2.5 Flash Image / Nano Banana）
// キャプションを英語画像プロンプトに変換 → Nano Bananaで画像生成 → Cloudinaryに保存
// ════════════════════════════════════════
async function captionToImagePrompt(caption, aspectRatio, styleHint) {
  const apiKey = process.env.GEMINI_API_KEY;
  const arNote = aspectRatio === '9:16' ? 'vertical 9:16 for Instagram Reel thumbnail'
              : aspectRatio === '4:5' ? 'vertical 4:5 for Instagram feed'
              : 'square 1:1 for Instagram feed';
  const styleNote = styleHint ? `\nAdditional style hint from the user: ${styleHint}` : '';
  const sys = `You convert an Instagram Japanese caption into a concise, high-quality English image prompt for a text-to-image model. Rules:
- Focus on subject, mood, composition, lighting, palette, style. Avoid brand names.
- Keep it under 80 words, single line, natural English.
- Never include on-image text unless the caption clearly requires it (the user will add text later in Canva).
- Target: ${arNote}.${styleNote}
Output only the prompt text.`;
  const body = {
    contents: [{ role: 'user', parts: [{ text: 'Caption:\n' + caption }] }],
    system_instruction: { parts: [{ text: sys }] }
  };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const d = await r.json();
  if (d.error) throw new Error('プロンプト生成失敗: ' + d.error.message);
  return (d.candidates?.[0]?.content?.parts?.[0]?.text || '').trim() || 'clean minimal instagram-style photo';
}

// 画像モデルは環境変数で上書き可、なければ複数候補を順に試す
// Nano Banana は名称変更歴があるため、404時は次候補にフォールバック
let _cachedImgModel = process.env.IMAGE_MODEL || '';
const IMAGE_MODEL_CANDIDATES = [
  'gemini-2.5-flash-image',
  'gemini-2.5-flash-image-preview',
  'gemini-2.0-flash-preview-image-generation',
  'imagen-3.0-generate-002'
];

async function callImageModel(modelName, prompt, apiKey) {
  const isImagen = modelName.startsWith('imagen');
  const body = isImagen
    ? { instances: [{ prompt }], parameters: { sampleCount: 1 } }
    : { contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['IMAGE'] } };
  const endpoint = isImagen ? 'predict' : 'generateContent';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:${endpoint}?key=${apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const d = await r.json();
  if (d.error) {
    const notFound = /not found|not supported|is not/i.test(d.error.message || '');
    const err = new Error(d.error.message);
    err.notFound = notFound;
    throw err;
  }
  // Imagen: predictions[0].bytesBase64Encoded / Gemini image: candidates[0].content.parts[].inline_data
  if (isImagen) {
    const b64 = d.predictions?.[0]?.bytesBase64Encoded;
    if (!b64) throw new Error('Imagen: 画像データが返ってきませんでした');
    return { data: b64, mime: 'image/png' };
  }
  const parts = d.candidates?.[0]?.content?.parts || [];
  const imgPart = parts.find(p => p.inline_data || p.inlineData);
  const inlineData = imgPart?.inline_data || imgPart?.inlineData;
  if (!inlineData?.data) throw new Error('画像データが返ってきませんでした');
  return { data: inlineData.data, mime: inlineData.mime_type || inlineData.mimeType || 'image/png' };
}

async function generateOneImage(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  // 一度成功したモデル名はキャッシュして使い回す
  const tries = _cachedImgModel
    ? [_cachedImgModel, ...IMAGE_MODEL_CANDIDATES.filter(m => m !== _cachedImgModel)]
    : IMAGE_MODEL_CANDIDATES;
  let lastErr;
  for (const m of tries) {
    try {
      const img = await callImageModel(m, prompt, apiKey);
      if (_cachedImgModel !== m) {
        _cachedImgModel = m;
        console.log(`🎨 [IMAGE MODEL] using: ${m}`);
      }
      const uploadRes = await cloudinary.uploader.upload(`data:${img.mime};base64,${img.data}`, {
        resource_type: 'image', folder: 'willgram/ai-drafts'
      });
      return uploadRes.secure_url;
    } catch (e) {
      lastErr = e;
      if (!e.notFound) throw new Error('画像生成失敗: ' + e.message);
      console.warn(`[IMAGE MODEL] ${m} 未対応→次候補: ${e.message}`);
    }
  }
  throw new Error('画像生成失敗: 使えるモデルが見つかりませんでした / ' + (lastErr?.message || ''));
}

app.post('/api/images/generate', requireAuth, async (req, res) => {
  if (!process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'GEMINI_API_KEYが未設定です' });
  const { caption = '', aspect_ratio = '1:1', count = 4, style_hint = '' } = req.body;
  if (!caption.trim()) return res.status(400).json({ error: 'キャプションが必要です' });
  const n = Math.max(1, Math.min(parseInt(count, 10) || 4, 4));
  const ar = ['1:1', '4:5', '9:16'].includes(aspect_ratio) ? aspect_ratio : '1:1';
  try {
    const basePrompt = await captionToImagePrompt(caption, ar, style_hint);
    console.log(`🎨 [IMAGE PROMPT] user=${req.user.email} ar=${ar}: ${basePrompt.slice(0, 120)}`);
    // 各枚バリエーションを持たせるため軽微に変える
    const variants = [basePrompt,
      basePrompt + ' — different composition, alternative angle',
      basePrompt + ' — softer lighting, warm palette variant',
      basePrompt + ' — bolder contrast, moody alternative variant'];
    const promises = Array.from({ length: n }, (_, i) => generateOneImage(variants[i] || basePrompt).then(url => ({ url, prompt: variants[i] || basePrompt })).catch(e => ({ error: e.message })));
    const results = await Promise.all(promises);
    const images = results.filter(r => r.url);
    if (!images.length) throw new Error(results.map(r => r.error).filter(Boolean).join(' / ') || '全て生成失敗');
    res.json({ ok: true, images, base_prompt: basePrompt });
  } catch (e) {
    console.error('❌ [IMAGE GEN ERROR]', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ════════════════════════════════════════
// Instagram 連携アカウント情報 API（instagram_business_basic の用途）
// 連携した本人アカウントのプロフィールと最近の投稿を取得して、アプリ内の
// ダッシュボードに表示する。これにより basic 権限のユースケースが明確になる。
// ════════════════════════════════════════
app.get('/api/instagram/profile', requireAuth, async (req, res) => {
  const acc = req.query.ig_user_id
    ? getIgAccountByIgUserId(req.user.id, req.query.ig_user_id)
    : getActiveIgAccount(req.user.id);
  if (!acc) return res.status(400).json({ error: 'Instagramが連携されていません' });
  const base = igApiBase(acc);
  const token = acc.access_token;
  const igId = acc.ig_user_id;
  try {
    // フィールドを段階的に縮退して取得する（profile_picture_url は最後まで残す）
    const tries = [
      'username,account_type,media_count,followers_count,follows_count,profile_picture_url,name,biography',
      'username,account_type,media_count,profile_picture_url,name,biography',
      'username,account_type,media_count,profile_picture_url',
      'username,account_type,media_count'
    ];
    let d = null;
    for (const fields of tries) {
      const r = await fetch(`${base}/${igId}?fields=${fields}&access_token=${token}`);
      d = await r.json();
      if (!d.error) break;
      console.warn(`[IG PROFILE] fields=${fields} 失敗:`, d.error.message);
    }
    if (!d || d.error) throw new Error(d?.error?.message || 'profile取得失敗');
    res.json(d);
  } catch (e) {
    console.error('[IG PROFILE ERROR]', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/instagram/media', requireAuth, async (req, res) => {
  const acc = req.query.ig_user_id
    ? getIgAccountByIgUserId(req.user.id, req.query.ig_user_id)
    : getActiveIgAccount(req.user.id);
  if (!acc) return res.status(400).json({ error: 'Instagramが連携されていません' });
  const base = igApiBase(acc);
  const token = acc.access_token;
  const igId = acc.ig_user_id;
  const limit = Math.min(parseInt(req.query.limit, 10) || 12, 25);
  try {
    const fields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count';
    let r = await fetch(`${base}/${igId}/media?fields=${fields}&limit=${limit}&access_token=${token}`);
    let d = await r.json();
    if (d.error) {
      console.warn('[IG MEDIA] full fields失敗、最小で再取得:', d.error.message);
      r = await fetch(`${base}/${igId}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp&limit=${limit}&access_token=${token}`);
      d = await r.json();
      if (d.error) throw new Error(d.error.message);
    }
    res.json(d.data || []);
  } catch (e) {
    console.error('[IG MEDIA ERROR]', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ════════════════════════════════════════
// Instagram 直接投稿 API（キャプションタブから）
// ════════════════════════════════════════
app.post('/api/publish-direct', requireAuth, async (req, res) => {
  // body.ig_user_id で投稿先を指定できる（複数アカウント対応）。未指定はアクティブを使用
  const igAccount = req.body.ig_user_id
    ? getIgAccountByIgUserId(req.user.id, req.body.ig_user_id)
    : getActiveIgAccount(req.user.id);
  if (!igAccount) return res.status(400).json({ error: 'Instagramが連携されていません' });

  const { image_url, image_urls, caption } = req.body;
  const urls = image_urls?.length ? image_urls : (image_url ? [image_url] : []);
  if (!urls.length) return res.status(400).json({ error: '画像URLが必要です' });
  if (!caption) return res.status(400).json({ error: 'キャプションが必要です' });

  const token = igAccount.access_token;
  const igId  = igAccount.ig_user_id;
  const base  = igApiBase(igAccount);

  try {
    let creationId;

    if (urls.length === 1) {
      // ── 単枚投稿 ──
      const r = await fetch(`${base}/${igId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_url: urls[0], caption, access_token: token })
      });
      const d = await r.json();
      console.log(`📦 [DIRECT CONTAINER]`, JSON.stringify(d));
      if (!d.id) throw new Error('コンテナ作成失敗: ' + (d.error?.message || JSON.stringify(d)));
      creationId = d.id;
    } else {
      // ── カルーセル投稿 ──
      // ① 各画像のアイテムコンテナ作成
      const childIds = [];
      for (const url of urls) {
        const r = await fetch(`${base}/${igId}/media`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image_url: url, is_carousel_item: true, access_token: token })
        });
        const d = await r.json();
        console.log(`📦 [CAROUSEL ITEM]`, JSON.stringify(d));
        if (!d.id) throw new Error('カルーセルアイテム作成失敗: ' + (d.error?.message || JSON.stringify(d)));
        childIds.push(d.id);
      }
      // ② カルーセルコンテナ作成
      const r = await fetch(`${base}/${igId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ media_type: 'CAROUSEL', children: childIds.join(','), caption, access_token: token })
      });
      const d = await r.json();
      console.log(`📦 [CAROUSEL CONTAINER]`, JSON.stringify(d));
      if (!d.id) throw new Error('カルーセルコンテナ作成失敗: ' + (d.error?.message || JSON.stringify(d)));
      creationId = d.id;
    }

    await new Promise(r => setTimeout(r, 3000));

    const publishRes = await fetch(`${base}/${igId}/media_publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creation_id: creationId, access_token: token })
    });
    const publishData = await publishRes.json();
    console.log(`🚀 [DIRECT PUBLISH]`, JSON.stringify(publishData));
    if (!publishData.id) throw new Error('投稿失敗: ' + (publishData.error?.message || JSON.stringify(publishData)));

    console.log(`✅ [DIRECT POSTED] ig_post_id=${publishData.id} (${urls.length}枚)`);
    res.json({ ok: true, ig_post_id: publishData.id });
  } catch (e) {
    console.error('❌ [DIRECT PUBLISH ERROR]', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ════════════════════════════════════════
// Instagram 投稿 API
// ════════════════════════════════════════
app.post('/api/posts/:id/publish', requireAuth, async (req, res) => {
  const post = db.prepare('SELECT * FROM scheduled_posts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!post) return res.status(404).json({ error: '投稿が見つかりません' });

  // 投稿に紐付いた IG アカウントを優先、なければアクティブ
  const igAccount = getIgAccountByIgUserId(req.user.id, post.ig_user_id) || getActiveIgAccount(req.user.id);
  if (!igAccount) return res.status(400).json({ error: 'Instagramが連携されていません' });

  const caption = [post.caption, post.hashtags].filter(Boolean).join('\n\n');
  // DB保存の画像を優先、なければリクエストbodyの画像にフォールバック（モーダルで後から追加する場合）
  const image_url = post.image_url || req.body.image_url;
  if (!image_url) return res.status(400).json({ error: '画像を選択してください' });

  // モーダルで新しい画像がアップロードされた場合はDBも更新する（スケジューラー向け）
  if (req.body.image_url && req.body.image_url !== post.image_url) {
    db.prepare('UPDATE scheduled_posts SET image_url = ? WHERE id = ?').run(req.body.image_url, post.id);
  }

  const attemptAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
  try {
    // ファーストコメントを取得（body優先、なければDB値）
    const firstComment = (req.body.first_comment ?? post.first_comment ?? '').trim();
    if (req.body.first_comment !== undefined && req.body.first_comment !== post.first_comment) {
      db.prepare('UPDATE scheduled_posts SET first_comment = ? WHERE id = ?').run(firstComment, post.id);
    }
    const igPostId = await publishToInstagram(igAccount, image_url, caption, firstComment);
    // 成功：ステータス更新＋エラー情報＋リトライカウントもクリア＋ig_post_id保存＋紐付け先IGアカウントも記録
    db.prepare(`UPDATE scheduled_posts SET status='posted', last_error='', retry_count=0, ig_post_id=?, ig_user_id=?, last_attempt_at=? WHERE id=?`)
      .run(igPostId || '', igAccount.ig_user_id, attemptAt, post.id);
    console.log(`✅ [POSTED] post_id=${post.id} ig_user_id=${igAccount.ig_user_id} ig_post_id=${igPostId}`);
    res.json({ ok: true, ig_post_id: igPostId });
  } catch (e) {
    // 失敗：エラー情報を記録（ステータスは保留）
    db.prepare(`UPDATE scheduled_posts SET last_error=?, last_attempt_at=? WHERE id=?`)
      .run(e.message, attemptAt, post.id);
    console.error('❌ [PUBLISH ERROR]', e.message);
    res.status(500).json({ error: e.message });
  }
});

// 失敗ステータスのリセット（再試行用）：retry_count=0, status='scheduled'
app.patch('/api/posts/:id/retry', requireAuth, (req, res) => {
  const post = db.prepare('SELECT * FROM scheduled_posts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!post) return res.status(404).json({ error: '投稿が見つかりません' });
  if (post.status !== 'failed') return res.status(400).json({ error: '失敗ステータスの投稿のみ再試行できます' });
  db.prepare(`UPDATE scheduled_posts SET status='scheduled', retry_count=0, last_error='' WHERE id=?`)
    .run(post.id);
  res.json({ ok: true });
});

// ════════════════════════════════════════
// 管理者 API
// ════════════════════════════════════════

// 管理者チェック
app.get('/api/admin/check', requireAdmin, (req, res) => {
  res.json({ ok: true, email: req.user.email });
});

// ユーザー一覧（トークン期限・投稿統計付き）
app.get('/api/admin/users', requireAdmin, (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.email, u.tag, u.plan, u.created_at,
           ia.ig_username, ia.connected_at, ia.token_expires_at,
           (SELECT COUNT(*) FROM scheduled_posts sp WHERE sp.user_id = u.id) AS post_count,
           (SELECT COUNT(*) FROM scheduled_posts sp WHERE sp.user_id = u.id AND sp.status = 'failed') AS failed_count
    FROM users u
    LEFT JOIN instagram_accounts ia ON ia.user_id = u.id
    ORDER BY u.created_at DESC
  `).all();
  res.json({ ok: true, users });
});

// 全体統計
app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const stats = {
    total_users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    ig_connected: db.prepare('SELECT COUNT(*) AS c FROM instagram_accounts').get().c,
    total_posts: db.prepare('SELECT COUNT(*) AS c FROM scheduled_posts').get().c,
    posted_count: db.prepare(`SELECT COUNT(*) AS c FROM scheduled_posts WHERE status='posted'`).get().c,
    failed_count: db.prepare(`SELECT COUNT(*) AS c FROM scheduled_posts WHERE status='failed'`).get().c,
    scheduled_count: db.prepare(`SELECT COUNT(*) AS c FROM scheduled_posts WHERE status='scheduled'`).get().c,
    tokens_expiring_soon: db.prepare(`
      SELECT COUNT(*) AS c FROM instagram_accounts
      WHERE token_expires_at IS NOT NULL
        AND datetime(token_expires_at) < datetime('now', '+7 days')
    `).get().c
  };
  res.json({ ok: true, stats });
});

// 指定ユーザーのトークンを手動で更新
app.post('/api/admin/users/:id/refresh-token', requireAdmin, async (req, res) => {
  const acc = db.prepare('SELECT * FROM instagram_accounts WHERE user_id = ?').get(req.params.id);
  if (!acc) return res.status(404).json({ error: 'Instagram連携が見つかりません' });
  try {
    const result = await refreshInstagramToken(acc);
    res.json({ ok: true, token_expires_at: result.token_expires_at, expires_in_days: Math.floor(result.expires_in / 86400) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 手動バックアップ
app.post('/api/admin/backup', requireAdmin, async (req, res) => {
  try {
    await backupDatabase();
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// バックアップ一覧
app.get('/api/admin/backups', requireAdmin, (req, res) => {
  try {
    if (!fs.existsSync(BACKUP_DIR)) return res.json({ ok: true, backups: [] });
    const files = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('data-') && f.endsWith('.sqlite'))
      .map(f => {
        const stat = fs.statSync(path.join(BACKUP_DIR, f));
        return { name: f, size: stat.size, mtime: stat.mtime };
      })
      .sort((a, b) => b.mtime - a.mtime);
    res.json({ ok: true, backups: files });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// タグ更新
app.patch('/api/admin/users/:id/tag', requireAdmin, (req, res) => {
  const { tag } = req.body;
  db.prepare('UPDATE users SET tag = ? WHERE id = ?').run(tag ?? '', req.params.id);
  res.json({ ok: true });
});

// ユーザー削除
app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ════════════════════════════════════════
// 共通：Instagram投稿処理
// ════════════════════════════════════════
async function publishToInstagram(igAccount, image_url_or_urls, caption, firstComment) {
  const token = igAccount.access_token;
  const igId  = igAccount.ig_user_id;
  const base  = igApiBase(igAccount);

  // image_url_or_urls は文字列（単画像）またはJSON文字列/配列（カルーセル）
  let urls = image_url_or_urls;
  if (typeof urls === 'string') {
    try { urls = JSON.parse(urls); } catch { urls = [urls]; }
  }
  if (!Array.isArray(urls)) urls = [urls];
  urls = urls.filter(Boolean);

  let creationId;

  if (urls.length === 1) {
    // 単画像
    const containerRes = await fetch(`${base}/${igId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: urls[0], caption, access_token: token })
    });
    const containerData = await containerRes.json();
    if (!containerData.id) throw new Error('コンテナ作成失敗: ' + (containerData.error?.message || JSON.stringify(containerData)));
    creationId = containerData.id;
  } else {
    // カルーセル
    const childIds = [];
    for (const url of urls) {
      const childRes = await fetch(`${base}/${igId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_url: url, is_carousel_item: true, access_token: token })
      });
      const childData = await childRes.json();
      if (!childData.id) throw new Error('カルーセル子コンテナ作成失敗: ' + (childData.error?.message || JSON.stringify(childData)));
      childIds.push(childData.id);
    }
    const carouselRes = await fetch(`${base}/${igId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ media_type: 'CAROUSEL', children: childIds.join(','), caption, access_token: token })
    });
    const carouselData = await carouselRes.json();
    if (!carouselData.id) throw new Error('カルーセルコンテナ作成失敗: ' + (carouselData.error?.message || JSON.stringify(carouselData)));
    creationId = carouselData.id;
  }

  await new Promise(r => setTimeout(r, 3000));

  const publishRes = await fetch(`${base}/${igId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: creationId, access_token: token })
  });
  const publishData = await publishRes.json();
  if (!publishData.id) throw new Error('投稿失敗: ' + (publishData.error?.message || JSON.stringify(publishData)));

  // ファーストコメント自動投稿（失敗してもメイン投稿は成功扱い）
  if (firstComment?.trim()) {
    try {
      const commentRes = await fetch(`${base}/${publishData.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: firstComment.trim(), access_token: token })
      });
      const commentData = await commentRes.json();
      if (!commentData.id) {
        console.warn(`⚠️ [FIRST-COMMENT] media_id=${publishData.id} 失敗:`, commentData.error?.message || JSON.stringify(commentData));
      } else {
        console.log(`💬 [FIRST-COMMENT] media_id=${publishData.id} comment_id=${commentData.id}`);
      }
    } catch (e) {
      console.warn(`⚠️ [FIRST-COMMENT] media_id=${publishData.id} 例外:`, e.message);
    }
  }

  return publishData.id;
}

// ════════════════════════════════════════
// エラーログファイル出力（軽量版）
// ════════════════════════════════════════
const LOG_DIR = path.join(__dirname, 'logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

function logError(tag, message, meta = {}) {
  const ts = new Date().toISOString();
  const date = ts.slice(0, 10);
  const logFile = path.join(LOG_DIR, `error-${date}.log`);
  const line = JSON.stringify({ ts, tag, message, ...meta }) + '\n';
  fs.appendFile(logFile, line, err => { if (err) console.error('logError write failed:', err.message); });
}

// console.error 経由のログをファイルにも出す
const origConsoleError = console.error.bind(console);
console.error = (...args) => {
  origConsoleError(...args);
  try {
    const msg = args.map(a => a instanceof Error ? a.stack || a.message : (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    logError('console.error', msg);
  } catch {}
};

// ════════════════════════════════════════
// DB自動バックアップ（日次・7世代保持）
// ════════════════════════════════════════
const BACKUP_DIR = path.join(__dirname, 'backups');
const BACKUP_KEEP = 7; // 何世代残すか

async function backupDatabase() {
  try {
    if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const dest = path.join(BACKUP_DIR, `data-${stamp}.sqlite`);
    // SQLiteの整合性を保つため better-sqlite3 の .backup() を使用
    await db.backup(dest);
    console.log(`💾 [BACKUP] ${dest} を作成`);

    // 古いバックアップを削除（7世代より古いものを削除）
    const files = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('data-') && f.endsWith('.sqlite'))
      .sort();
    if (files.length > BACKUP_KEEP) {
      const toDelete = files.slice(0, files.length - BACKUP_KEEP);
      for (const f of toDelete) {
        fs.unlinkSync(path.join(BACKUP_DIR, f));
        console.log(`🗑️  [BACKUP] 古いバックアップ ${f} を削除`);
      }
    }
  } catch (e) {
    console.error('❌ [BACKUP] エラー:', e.message);
  }
}

// 起動時に1回 + 毎日午前2時（JST = UTC 17:00）に実行
setTimeout(() => backupDatabase(), 60000);
cron.schedule('0 17 * * *', () => backupDatabase());

// ════════════════════════════════════════
// Instagram トークン自動更新
// ════════════════════════════════════════
// Long-Lived Token は60日有効。期限24時間以上前なら何度でも refresh 可能。
// 期限まで残り20日以下のアカウントを対象に毎日1回 refresh を試みる。
async function refreshInstagramToken(account) {
  const url = `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${account.access_token}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error?.message || JSON.stringify(data));
  }
  // expires_in は秒数。SQLite用に datetime('now', '+N seconds') 形式で保存
  const expiresAt = new Date(Date.now() + data.expires_in * 1000)
    .toISOString().slice(0, 19).replace('T', ' '); // "YYYY-MM-DD HH:MM:SS"
  db.prepare('UPDATE instagram_accounts SET access_token = ?, token_expires_at = ? WHERE id = ?')
    .run(data.access_token, expiresAt, account.id);
  return { access_token: data.access_token, token_expires_at: expiresAt, expires_in: data.expires_in };
}

async function refreshExpiringTokens() {
  // 残り20日以下 かつ 残り24時間以上のアカウントを対象（refresh APIの制約）
  // 注: FB Login経由（connection_type='facebook'）のPage Tokenは無期限なので対象外
  const accounts = db.prepare(`
    SELECT * FROM instagram_accounts
    WHERE token_expires_at IS NOT NULL
      AND connection_type = 'instagram'
      AND datetime(token_expires_at) < datetime('now', '+20 days')
      AND datetime(token_expires_at) > datetime('now', '+1 days')
  `).all();
  if (accounts.length === 0) return;
  console.log(`🔄 [TOKEN-REFRESH] ${accounts.length}件のトークン更新を試行...`);
  for (const acc of accounts) {
    try {
      const result = await refreshInstagramToken(acc);
      const days = Math.floor(result.expires_in / 86400);
      console.log(`  ✅ @${acc.ig_username} (id=${acc.id}) 更新成功（残り約${days}日）`);
    } catch (e) {
      console.error(`  ❌ @${acc.ig_username} (id=${acc.id}) 失敗:`, e.message);
    }
  }
}

// 起動時に1回 + 毎日午前3時（JST）に実行
// cronはサーバーTZに依存するが、頻度的に問題なし
setTimeout(() => { refreshExpiringTokens().catch(e => console.error('[TOKEN-REFRESH] startup error:', e.message)); }, 30000);
cron.schedule('0 18 * * *', async () => {
  // UTC 18:00 = JST 03:00
  try {
    await refreshExpiringTokens();
  } catch (e) {
    console.error('[TOKEN-REFRESH] cron error:', e.message);
  }
});

// ════════════════════════════════════════
// スケジューラー（毎分チェック）
// ════════════════════════════════════════
const MAX_RETRY = 5; // 最大リトライ回数（これを超えたら failed ステータス）

cron.schedule('* * * * *', async () => {
  // VPSのタイムゾーンに依存せず、常にJST（UTC+9）で比較
  // DBのscheduled_atはブラウザのdatetime-local形式 "YYYY-MM-DDTHH:MM"（JST）
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const now = jstNow.toISOString().slice(0, 16); // "YYYY-MM-DDTHH:MM" in JST
  const duePosts = db.prepare(`
    SELECT * FROM scheduled_posts
    WHERE status = 'scheduled'
    AND scheduled_at <= ?
  `).all(now);

  for (const post of duePosts) {
    const attemptAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
    try {
      if (!post.image_url) {
        const msg = '画像URLが未設定';
        console.warn(`⚠️ [SCHEDULER] post_id=${post.id} ${msg} - failed扱い`);
        db.prepare(`UPDATE scheduled_posts SET status='failed', last_error=?, last_attempt_at=? WHERE id=?`)
          .run(msg, attemptAt, post.id);
        continue;
      }
      // 投稿に紐付いた IG アカウントを優先、なければアクティブ
      const igAccount = getIgAccountByIgUserId(post.user_id, post.ig_user_id) || getActiveIgAccount(post.user_id);
      if (!igAccount) {
        const msg = 'Instagramアカウント未連携';
        console.warn(`⚠️ [SCHEDULER] post_id=${post.id} ${msg} - failed扱い`);
        db.prepare(`UPDATE scheduled_posts SET status='failed', last_error=?, last_attempt_at=? WHERE id=?`)
          .run(msg, attemptAt, post.id);
        continue;
      }
      const caption = [post.caption, post.hashtags].filter(Boolean).join('\n\n');
      const igPostId = await publishToInstagram(igAccount, post.image_url, caption, post.first_comment);
      db.prepare(`UPDATE scheduled_posts SET status='posted', last_error='', retry_count=0, ig_post_id=?, ig_user_id=?, last_attempt_at=? WHERE id=?`)
        .run(igPostId || '', igAccount.ig_user_id, attemptAt, post.id);
      console.log(`✅ [SCHEDULER] post_id=${post.id} ig_user_id=${igAccount.ig_user_id} ig_post_id=${igPostId} 自動投稿完了`);
    } catch (e) {
      const newRetryCount = (post.retry_count || 0) + 1;
      const isFinal = newRetryCount >= MAX_RETRY;
      const newStatus = isFinal ? 'failed' : 'scheduled';
      db.prepare(`UPDATE scheduled_posts SET status=?, retry_count=?, last_error=?, last_attempt_at=? WHERE id=?`)
        .run(newStatus, newRetryCount, e.message, attemptAt, post.id);
      const tag = isFinal ? '🚫 [SCHEDULER-FAILED]' : '⚠️ [SCHEDULER-RETRY]';
      console.error(`${tag} post_id=${post.id} (${newRetryCount}/${MAX_RETRY}回目):`, e.message);
    }
  }
});

// ── グローバルエラーハンドラー（multerエラー等をJSONで返す）──
app.use((err, req, res, next) => {
  console.error('❌ [EXPRESS ERROR]', err.message);
  res.status(err.status || 500).json({ error: err.message || 'サーバーエラーが発生しました' });
});

app.listen(PORT, () => {
  console.log(`\n✅ サーバー起動: http://localhost:${PORT}`);
  console.log('   ブラウザで上記URLを開いてください\n');
});
