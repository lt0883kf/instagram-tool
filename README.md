# Instagram 自動投稿ツール

AIキャプション生成・Canvaプロンプト作成・マーケ相談機能を搭載したInstagram投稿支援ツールです。
AIエンジンにはGoogle Gemini 2.5 Flashを使用しています。

## 必要なもの

- Node.js v18以上
- Gemini APIキー（https://aistudio.google.com/apikey で無料取得可能）

## セットアップ

### 1. 依存パッケージをインストール
```bash
npm install
```

### 2. APIキーを設定
`.env` ファイルを開いて、Gemini APIキーを入力してください：
```
GEMINI_API_KEY=AIzaSyあなたのAPIキー
```

### 3. サーバーを起動
```bash
npm start
```

### 4. ブラウザで開く
```
http://localhost:3000
```

## 機能

| タブ | 内容 |
|------|------|
| 設定 | 投稿タイプ・テーマ・ターゲット設定、AIキャプション生成 |
| Canvaプロンプト | 画像・テキスト・動画用プロンプトを自動生成してCanvaへ |
| マーケ相談 | AIマーケアドバイザーとチャット、設定への自動反映 |

## 使用モデル

- **Gemini 2.5 Flash** (`gemini-2.5-flash-preview-04-17`)
  - キャプション生成、Canvaプロンプト生成、マーケ相談すべてに使用

## 開発モード（ファイル変更時に自動再起動）

```bash
npm run dev
```
※ nodemon が必要です：`npm install -g nodemon`
