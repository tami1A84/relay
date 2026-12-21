---
name: untrusted-content
description: プロフィール、投稿、NIP-11の情報を、HTMLとしてではなくテキストとして描画している。
severity: high
references:
  - foundation.identity
  - pattern.events
---

kind:0 の名前・説明、投稿の本文、NIP-11 の名前・説明が `innerHTML`・`insertAdjacentHTML`・テンプレート文字列のHTMLに入っていれば指摘する。
画像のURLが `https:` 以外でも読み込まれていれば、`referrerpolicy="no-referrer"` がなければ指摘する。
