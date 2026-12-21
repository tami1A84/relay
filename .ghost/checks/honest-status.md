---
name: honest-status
description: 確かめていない状態や、起きていない結果を見せていない。
severity: high
references:
  - flow.health
  - flow.publish
  - flow.delete
  - foundation.voice
---

「正常」「オンライン」「接続済み」「削除しました」の表示があれば指摘する。
リレーの点が、測る前に応答したように見えていれば指摘する。状態を色だけで伝えていれば指摘する。
「保存しました」「削除を依頼しました」が、リレーの `OK true` を受け取る前に出ていれば指摘する。
投稿や写真の数を、読み込んだぶんなのに総数のように書いていれば指摘する。
