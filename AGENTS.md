# AGENTS.md

「リレー」は、自分のNostrのリレーに何があるかが、iCloud のようにひと目でわかり、その場で直せる、
iPhoneのSafari（ホーム画面Webアプリ）向けのWebアプリです。

## デザインとブランド

UI、コピー、鍵・署名・公開する書き込み・削除の依頼を作る前に、必ず ghost のガイドを読んでください。

```sh
npx @design-intelligence/ghost gather "<これからやること>"
npx @design-intelligence/ghost pull <当てはまるID…>
```

- トークンの出どころは `.ghost/materials/tokens.css` だけです。色・角丸・余白・時間を直接書かないでください。
- アプリアイコンの元の絵は `.ghost/materials/app-icon-source.jpg` です。描き直さないでください。ホーム画面のアイコンは白い地を残さず、`.ghost/materials/app-icon-square.jpg`・`app-icon-maskable.jpg` から `python3 scripts/build-icons.py` で書き出します。
- 変更したら `npx @design-intelligence/ghost validate` と
  `npx @design-intelligence/ghost review --base "$(git merge-base origin/main HEAD)"` を実行してください。
- 説明文は置きません。エラーと、削除の依頼の確認のときだけ1文出します。
- 署名して公開するのは、「保存」と「削除を依頼」の確認のシートからだけです。自動で公開しません。
- ガイドに書かれていない、鍵・署名・公開する書き込み・公開先のリレー・新しいリストの種類・新しい画面に関わる判断は、実装する前に人間に確認してください。
- atwig.xyz への引っ越し（オーナーの決定、2026-12-21、連絡先 issue #20）：4つのアプリを contact・message・post・relay の .atwig.xyz にまとめる。`relay.atwig.xyz` で動くときだけ、パスキーの rpId を `atwig.xyz`（4つで共通）にし、パスキーを作ってよい場所にも入れる（`src/lib/keys.ts`）。今のドメインでの動きは変えない。
- 初回の画面とサインインは、@twig の4つのアプリ（連絡先・メッセージ・ポスト・リレー）で同じ形・順・言葉にする（オーナーの依頼、2026-12-22）。決まりは `.ghost/flow.signin.md` の「4つのアプリで共通」。1つを変えるときは、4つを一緒に変える。
- 4つのアプリ（連絡先・メッセージ・ポスト・リレー）で共通にする部品と決まり（鍵とパスキー、人の表し方、時刻、言葉、コピー、リレー、シート、アイコン、トークン）は `.ghost/foundation.family.md` にある。4つに同じ文で置くので、1つを変えるときは4つを一緒に変える（オーナーの依頼、2026-12-22）。共通部品のコピー（同じ名前のファイル）を直すときは、同じ部品を持つアプリのコピーも同じに直す。
- パソコン（マウスとキーボード）での画面は `.ghost/foundation.desktop.md`。9つのアプリで同じ決まり（前半）と、このアプリの分け方（最後の節）がある。ホームはカードを広げ、ほかの画面では左に行き先の列を置く（`src/ui/side.ts`、`src/main.ts` の `arrange`）、キーは `src/lib/shortcuts.ts`。スタイルは `src/desktop.css` だけに書き、ぜんぶを `(hover: hover) and (pointer: fine)` の中に入れる。iPhone の画面は変えない（オーナーの依頼、2026-12-26）。
- 検索欄のマイクは `src/lib/dictate.ts`（決まりは `.ghost/platform.safari.md` の「検索のマイク」）。連絡先・ポストは `app/dictate.js`、メッセージ・リレー・カレンダーは `src/lib/dictate.ts` で、中身は同じ。直すときは、5つとも同じに直す（オーナーの依頼、2026-12-29）。
