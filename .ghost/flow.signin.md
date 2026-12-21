---
for: 初回起動、サインイン、サインアウト、鍵の取り込み、署名。オーナーの「メッセージ」「連絡先」「ポスト」と同じ Nosskey（パスキー）の方式。
materials:
  - https://github.com/ocknamo/nosskey-sdk
---

## Usage

鍵はパスキーが守る。ユーザーが見るのは「Face IDで確認」だけ。方式は「メッセージ」と同じにする。
読むだけなら鍵は要らない（公開鍵だけで、リストも写真も投稿も取れる）。Face IDを求めるのは、保存と削除の依頼のときだけ。

## Rules

- 初回の画面：アプリアイコン、「リレー」、主ボタン「パスキーで始める」、テキストボタン「既存のキーではじめる」。
  ブラウザに NIP-07 の拡張機能（`window.nostr`）があるときだけ、3つ目に「拡張機能でサインイン」を出す。
- 起動時の確認は `getClientCapabilities()`（`isPrfSupported()` は使わない）。
- `userVerification: 'required'`。パスキーを作ってよいホストは `localhost`、本番の `www.arelay.xyz` と `arelay.xyz`、実機テストの `relay-beta-one-20.vercel.app`（どれもオーナーの指定、2026-12-21）、ビルドの環境変数 `VITE_PASSKEY_HOSTS`（カンマ区切り）に並べたものだけ。
  本番の rpId は `arelay.xyz`（www からもドメインそのものからも同じパスキー）。テストの場所で作ったパスキーは本番では使えない。
- 署名は SDK の `NosskeyManager.signEvent`（または NIP-07 の `window.nostr.signEvent`）。秘密鍵をアプリのコードへ取り出さない。
- サインアウトは `clearCurrentKeyInfo()`。`clearStoredKeyInfo()` は使わない。サインアウトしたら、その鍵の保存データを消す。
- 既存の秘密鍵の取り込みは wrap モード。バックアップのファイルを保存するまで完了にしない。

## Never

- 初回の画面に nsec の貼り付けを直接置かない。代わりに「既存のキーではじめる」のシートの中。
- 一覧を見るだけでFace IDを求めない。
