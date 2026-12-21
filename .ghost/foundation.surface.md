---
for: 地（空の壁紙）、カード（雲）、すりガラス、シート、上部のバー。
materials:
  - .ghost/materials/tokens.css
---

## Usage

画面は「空に浮かぶ雲」。地は空色の平らな面を斜めに重ねた壁紙で、スクロールしても動かない。
カードは白いすりガラスで、壁紙がうっすら透ける。iCloud.com のホームと同じ構図。

## Rules

- 壁紙は `body` の背景に固定（`background-attachment` ではなく、`position: fixed` の要素）。面は `--sky-1`〜`--sky-4` の4色まで。
- すりガラスは `background: var(--card-fill)`、`-webkit-backdrop-filter` と `backdrop-filter` に `var(--glass-filter)`、`box-shadow: var(--card-edge)`。`-webkit-` 付きを必ず併記する。
- ガラスを使うのは、カード（初回の画面のボタンの面を含む）、上部のバー、シート、メニュー、選択中の下部のバー、その場の知らせ（「保存しました」）だけ。
- カードの角は `--radius-card`。カードの中の行の面（編集の画面）は `--radius-group`。
- `prefers-reduced-transparency` と `prefers-contrast: more` では、トークンの側で不透明な面に切り替わる。コンポーネントで上書きしない。
- 1つのカードの頭（アイコン・見出し・要約）は、本文より少し濃い `--card-head` の帯にする。

## Never

- ガラスの上にガラスを重ねない。カードの中の行は不透明か、塗りなし。
- カードに太い影や浮き上がるホバーをつけない。代わりに、押したときに `--card-pressed` へ。
- カードの中にカードを入れない。
