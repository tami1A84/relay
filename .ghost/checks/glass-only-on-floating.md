---
name: glass-only-on-floating
description: すりガラスは、カード・上部のバー・シート・メニュー・選択のバーにだけ使われている。
severity: medium
references:
  - foundation.surface
---

`backdrop-filter` か `--glass-filter` を使っている箇所をすべて確認する。カード、上部のバー、シート、メニュー、選択のバー以外なら指摘する。
ガラスの中にガラスを重ねている場合、`-webkit-backdrop-filter` がない場合も指摘する。
