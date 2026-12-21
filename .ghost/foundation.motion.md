---
for: 押したときの反応、画面の切り替え、シート、読み込み中。
materials:
  - .ghost/materials/tokens.css
---

## Rules

- 押したら `:active` で `--card-pressed`（カード）か不透明度（ボタン）。時間は `--dur-fast`。
- シートは下から、`--dur-normal` と `--ease`。
- 動きは状態が変わった証拠としてだけ使う。ループは、確かめている最中の点の明滅だけ。
- `prefers-reduced-motion` では、明滅を止めて輪のまま待つ。

## Never

- スクロールのたびにカードをフェードインさせない。
- 浮かぶ・揺れる・光が流れる飾りを入れない。
