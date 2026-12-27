# リレー

自分の Nostr のリレーに何があるか（プロフィール、リレー設定、写真、投稿）が、
iCloud のようにひと目でわかり、その場で直せる、iPhone の Safari（ホーム画面の Web アプリ）向けのアプリです。
画面・コピー・挙動は `.ghost/` のブランドガイドに従います（AGENTS.md を参照）。

| カード | 中身 |
| --- | --- |
| プロフィール | kind:0（タップで編集）、確認済みアドレス（NIP-05）、Nostr ID |
| リレー | kind:10002（読み・書き）、kind:10050（DM の受信用）、kind:10007（検索）、インデクサー（この端末だけに保存、公開しない） |
| 写真 | kind:20 と kind:1 のうち、自分の Blossom サーバー（kind:10063）にある画像 |
| 投稿 | kind:1 |
| バックアップ | リレーから集めて端末（IndexedDB）に保管した自分のイベント。JSONL に書き出せる |

リレーごとに、この端末から WebSocket を開いた時間と NIP-11 の情報を出します。
写真と投稿、リアクションやリポスト、長文などの一覧は、バックアップで集めた全件から出し、選んで NIP-09 の削除の依頼（kind:5）を送れます。
リレーリストに新しいリレーを足して保存するときは、保管した自分のイベントを、署名はそのままで新しいリレーにも送れます（`.ghost/flow.backup.md`）。

## 動かす

```sh
npm install
npm run dev      # http://localhost:5173 （パスキーは localhost で作れます）
npm test         # リストの読み書き、削除の依頼、URL と画像の見分け方のテスト
npm run build    # dist/ に書き出し
```

パスキーは `localhost`、本番の `www.arelay.xyz`・`arelay.xyz`（rpId は `arelay.xyz`）、実機テストの `relay-beta-one-20.vercel.app` で作れます。ほかのドメインで使うには、ビルドの環境変数 `VITE_PASSKEY_HOSTS` にホスト名を入れます（カンマ区切り）。

## 構成

- `src/lib/lists.ts` — リストのタグ ⇄ 行、知らないタグを残す書き戻し、削除の依頼の中身。
- `src/lib/relays.ts` — アグリゲーターへの問い合わせ、リレーごとの問い合わせ、公開（OK true を数える）。
- `src/lib/health.ts` — リレーの状態（WebSocket の時間）と NIP-11。
- `src/lib/store.ts` — 状態、端末への保存、保存（`saveList`）と削除の依頼（`requestDeletion`）。
- `src/lib/backup.ts`・`vault.ts`・`archive.ts` — 保管するイベントの選び方、IndexedDB、集めると送り直す。
- `src/lib/keys.ts` — Nosskey（パスキー）。秘密鍵をアプリのコードへ取り出さない。
- `src/lib/signer.ts` — 隠した入り口（Nostr Login と NIP-07 の拡張機能）。署名・暗号化・復号を、そちらに頼む。
- `src/ui/` — ホーム、リレーとリストの編集、プロフィールの編集、写真と投稿、初回の画面。
- `public/icons/` — `.ghost/materials/app-icon-square.jpg`・`app-icon-maskable.jpg` から `python3 scripts/build-icons.py` で書き出したアイコン（`art-*.png` はアプリの中で見せる元の絵）。
