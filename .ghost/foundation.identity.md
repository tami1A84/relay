---
for: 自分のプロフィールの出し方。アバター、名前、確認済みアドレス、Nostr ID。リレーの名前と説明（NIP-11）。
materials:
  - .ghost/materials/tokens.css
---

## Usage

ホームの最初のカードは自分。写真 → 名前 → 確認済みアドレス（なければ Nostr ID）→「Nostr」の順。
写真は、アイコンの雲の形の窪みに収める（iCloud.com の構図）。

プロフィール（kind:0）もリレーの情報（NIP-11）も、他人や外のサーバーが書いたデータ。長すぎる名前、制御文字、HTML、壊れた画像URLが来る前提で扱う。

## Rules

- 知らない人の写真は自動で読み込まない。読み込むのは自分と、連絡先（kind:3 でフォローしている人）だけ。ほかの人は頭文字の円（`foundation.family`、オーナーの決定、2026-12-22）。
- 名前の優先順位：`display_name` → `name` → 確認済みアドレスの@より前 → 省略したNostr ID（`npub1q3…8xk2`）。
- 名前は1行、末尾を省略する。改行と制御文字は取り除く。
- アバターは円。`object-fit: cover`、`decoding="async"`、`referrerpolicy="no-referrer"`。写真がなければ `--avatar-fallback-bg` の円に頭文字。
- 確認済みアドレス（NIP-05）は、検証できたときだけ出す。
- プロフィールのカードはタップでプロフィールの編集（`pattern.profile`）。Nostr ID のコピーは上部のアバターのメニューから（「コピーしました」をその場に短く）。
- 文字は `textContent` で入れる。`innerHTML` に入れない（Obligation）。リレーのアイコン（NIP-11 の `icon`）は `https:` だけ。

## Never

- 写真がないときに人のシルエットを出さない。代わりに、灰色の円と頭文字。
- 16進数の公開鍵を出さない。代わりに、省略した Nostr ID。
