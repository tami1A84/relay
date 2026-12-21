---
for: プロフィールの編集の画面（#/profile）。ホームのプロフィールのカードから開く。
---

## Skeleton

```
header.topbar.glass   左：戻る  中央：プロフィール  右：保存（変更があるときだけ押せる）
main.editor
  div.profile-head    アバター / 名前 / Nostr ID
  div.group           項目ごとに：ラベル（--text-label）・入力欄・（間違いのときだけ）1文
```

## Rules

- 入力欄の文字は16px相当以上。自己紹介は複数行（`textarea`）。
- 入力中は、読み込みの知らせで画面を作り直さない。
- 保存は `flow.profile` のとおり。

## Never

- 入力欄の下に説明文を置かない。
