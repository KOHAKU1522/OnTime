# OnTime

OnTime は、締め切りと作業期間を一緒に管理できるタスク管理アプリです。期限が近いタスクと、そろそろ着手したいタスクを見比べて、今日の作業を決めやすくするために開発しました。

**[デモを開く](https://ontime-web-app.netlify.app/)**

初回ガイドを終えたら、ログイン画面で「ログインせずに使う」を選択してください。アカウント登録は不要です。開始日と期限を設定したタスクを作成し、カレンダーやガントチャートで作業期間を確認できます。

## 主な機能

- タスクの追加・編集・完了・削除と、削除の取り消し
- 開始日・期限・タグ・メモの設定
- カレンダーとガントチャートでの予定の確認
- 繰り返し行うタスクを作成するマクロ
- 自然言語で入力した予定を AI が解析し、タスクの登録を補助

ゲストのタスク・マクロ・設定は同じブラウザの `localStorage` に保存され、再読み込み後も残ります。サイトデータを消去すると失われます。ゲストのマクロはアプリを開いたときに実行されます。メールアドレスとパスワード、または Google でログインした場合は、ゲストとは別に Firestore でデータを管理します。

## 使用技術

| 用途 | 技術 |
| --- | --- |
| 画面とルーティング | React 19、React Router、CSS Modules |
| 認証とデータ保存 | Firebase Authentication、Cloud Firestore、localStorage |
| ホスティングと API | Netlify、Netlify Functions、Firebase Admin SDK、Gemini API |
| 開発と検証 | Node.js 24、Vite、esbuild、ESLint、Node.js Test Runner |

## 開発環境のセットアップ

1. Node.js 24.x と npm を用意し、リポジトリのルートで `npm ci` を実行します。
2. 開発用の Firebase プロジェクトにウェブアプリを登録します。ログイン機能を使う場合は Authentication でメール／パスワードと Google を有効にし、Cloud Firestore を作成して [セキュリティルール](firestore.rules) を適用します。
3. ルートに `.env.local` を作り、Firebase のウェブアプリ設定から次の値を転記します。先頭の4項目はゲスト利用時も起動・ビルドに必要です。

```dotenv
VITE_API_KEY=
VITE_AUTH_DOMAIN=
VITE_PROJECT_ID=
VITE_APP_ID=
VITE_STORAGE_BUCKET=
VITE_MESSAGING_SENDER_ID=
```

4. `npm run dev` を実行し、表示された URL を開きます。Vite 単体では AI 解析やニュース取得用の Netlify Functions は起動しません。

### テストとビルド

| コマンド | 内容 |
| --- | --- |
| `npm test` | ゲストの保存処理、日付処理、Functions などの自動テスト |
| `npm run lint` | ESLint による静的解析 |
| `npm run test:functions` | Lambda 相当の起動条件、ゲストの AI 利用、利用制限、ニュース処理の検証 |
| `npm run build:netlify` | フロントエンドと Functions のビルド |

## Netlify の設定とセキュリティ

Netlify は `dist/` を公開し、`netlify/functions/` から事前にバンドルした `netlify/build/` を Functions として使用します。Lambda では CommonJS のネイティブ `require(esm)` が無効なため、`firebase-admin → jwks-rsa → jose` の読み込みに事前バンドルが必要です。Firestore と実行時の protobuf ファイルは外部依存として残します。ソースの Functions を直接デプロイしないでください。

ビルド設定の変更は再デプロイ後に反映されます。Netlify の管理画面で `AWS_LAMBDA_JS_RUNTIME` を明示する場合は `nodejs24.x` に設定します。この変数は `netlify.toml` では指定できません。

AI 解析にはサーバー専用の `GEMINI_API_KEY`、`FIREBASE_PROJECT_ID`、`FIREBASE_CLIENT_EMAIL`、`FIREBASE_PRIVATE_KEY` が必要です。**秘密情報に `VITE_` を付けたり、認証情報を Git にコミットしたりしないでください。** 詳細は [SECURITY.md](SECURITY.md) を参照してください。

ゲストの AI 解析にもインターネット接続が必要で、ログイン時と同じ Function を呼び出します。IP ごとの利用制限には Netlify が提供するクライアント IP を使い、鍵付きハッシュを Firestore に保存します。ゲスト全体の上限は既定で毎分30回、1日500回です。`PARSE_TASK_GUEST_TOTAL_PER_MINUTE` と `PARSE_TASK_GUEST_TOTAL_PER_DAY` で変更できます。
