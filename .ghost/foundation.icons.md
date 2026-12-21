---
for: カードのアイコン、行のアイコン（追加、削除、戻る、詳細）。
materials:
  - .ghost/materials/tokens.css
---

## Usage

カードのアイコンは、白い角丸の四角に、空色を深くした `--tint` の線の記号を1つ。
iCloud.com の「アプリのアイコン＋見出し」の位置に置くが、記号は自前で描く。

- リレー：上下の矢印（読み・書き）
- メッセージ：吹き出し
- 検索：虫眼鏡
- お気に入り：星
- ブロック：斜線の円

## Rules

- 線は `--icon-stroke`、角は丸める。大きさは `--icon`（行）と `--app-icon`（カード）。
- 記号の色は `currentColor`。カードのアイコンは `--tint`、行のアイコンは `--label` か `--tint`。
- 装飾のアイコンには `aria-hidden="true"`。アイコンだけのボタンには `aria-label`。

## Never

- SF Symbolsの画像やAppleのアプリアイコンを使わない。
- 絵文字をアイコンの代わりにしない。
