# Minnnade (Cloudflare Workers + D1 版)

このフォルダは、自分のパソコンを使わずに **Cloudflare の無料枠** で 24時間公開・運用するための構成です。
クレジットカード登録不要・スリープなし・データ永続化（D1データベース）で動作します。

---

## 公開手順（ブラウザだけで完結する方法）

### 1. Cloudflare の無料アカウントを作成
1. [Cloudflare](https://www.cloudflare.com/ja-jp/) にアクセスして無料アカウントを作成します（クレジットカードは不要です）。

### 2. D1 データベースを作成
1. Cloudflare 管理画面の左メニューから **「ストレージとデータベース」→「D1 SQL データベース」** を開きます。
2. **「データベースを作成」** をクリックし、名前を `minnnade-db` にして作成します。
3. 作成されたデータベース画面の **「コンソール」** タブを開き、`schema.sql` の中身を貼り付けて実行します。
4. データベースの **データベース ID** をコピーし、`wrangler.jsonc` の `"YOUR_D1_DATABASE_ID"` を置き換えて保存します。

### 3. GitHub 経由で Workers にデプロイ
1. この `minnnade-cloudflare` フォルダの中身を GitHub のリポジトリ（非公開でも可）にアップロードします。
2. Cloudflare 管理画面の **「コンピューティング（Workers）」→「Workers と Pages」→「作成」** を開きます。
3. **「Git リポジトリをインポート」** を選び、アップロードしたリポジトリを選択してデプロイします。
4. デプロイ完了後、表示される `https://minnnade.<あなたのID>.workers.dev` の URL にアクセスすれば完了です！

---

## コマンドライン（Node.js / Wrangler）でデプロイする場合

PC に Node.js が入っている場合は、以下のコマンドだけで公開できます。

```bash
# 1. Cloudflare にログイン
npx wrangler login

# 2. D1 データベースを作成（出力された database_id を wrangler.jsonc に記入）
npx wrangler d1 create minnnade-db

# 3. テーブルを作成
npx wrangler d1 execute minnnade-db --remote --file=./schema.sql

# 4. デプロイ
npx wrangler deploy
```
