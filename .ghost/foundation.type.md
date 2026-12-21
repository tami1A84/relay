---
for: 文字を含む画面すべて。大きさ、太さ、書体、Dynamic Type、リレーのURL。
materials:
  - .ghost/materials/tokens.css
---

## Usage

書体はシステムフォントだけ（日本語はヒラギノ）。Webフォントは読み込まない。
大きさはiPhoneの文字サイズ（Dynamic Type）に従う。ルートに `font: -apple-system-body`、ほかは `rem`。
階層は、大きさの前に太さと色で作る。ホームのプロフィールの名前だけが大きい。

## Rules

- 文字のスタイルは `tokens.css` の `--text-*` だけ。
- フォントサイズを `px` で書かない（境界線とアイコンは除く）。
- 入力欄の文字は16px相当以上（Safariの自動拡大を防ぐ）。
- リレーのURL、Nostr ID は `--text-mono`。`wss://` は省いて見せ、行が溢れたら末尾を省略する。
- カードの要約は1行、末尾を省略する。
- 日本語は `line-break: strict`。

## Never

- Webフォントや装飾的な書体を足さない。
- 数字を大きく主役にしない（件数は要約の中の小さな数字）。
