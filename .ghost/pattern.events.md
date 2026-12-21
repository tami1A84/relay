---
for: 写真の画面（#/photos）と投稿の画面（#/notes）、イベントの詳細のシート、選択と削除の依頼。
---

## Skeleton

```
header.topbar.glass   左：戻る  中央：写真／投稿  右：選択（選択中は「キャンセル」）
main.events
  写真：正方形のタイルの格子（3列、iPadは5列）。依頼済みは左下に小さく「依頼済み」
  投稿：行（本文3行・日時・見つかったリレーの数）
  button「さらに読み込む」
footer.selectbar.glass（選択中だけ）  「n件を選択」・「削除を依頼（n）」
dialog.sheet  詳細：画像か本文・日時・見つかったリレーの一覧・Nostr IDのリンクをコピー・削除を依頼
```

## Rules

- タイルの画像は `loading="lazy"`、`decoding="async"`、`referrerpolicy="no-referrer"`、`object-fit: cover`。読めなければ灰色の面。
- 本文は `textContent`。改行は残し、3行で省略する。
- 選択中のタイル・行には、チェックの印と「選択済み」の読み上げ。
- 削除の依頼は `flow.delete` のとおり。

## Never

- 選択していないのに削除のボタンを出さない。
