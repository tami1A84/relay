---
name: glass-only-on-floating
description: すりガラスは、カード・上部のバー・シート・メニュー・選択のバー・知らせにだけ使われている。
severity: medium
references:
  - foundation.surface
---

`backdrop-filter` か `--glass-filter` を使っている箇所をすべて確認する。カード（初回の画面のボタンの面を含む）、上部のバー、シート、メニュー、選択のバー、知らせ以外なら指摘する。
ガラスの中にガラスを重ねている場合、`-webkit-backdrop-filter` がない場合も指摘する。
