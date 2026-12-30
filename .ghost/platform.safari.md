---
for: HTMLのhead、マニフェスト、アプリアイコン、ビューポート、スクロール、ストレージ、オフライン、共有、URL、リレーへの接続。
materials:
  - .ghost/materials/app-icon-source.jpg
---

## Usage

前提は **iOS 18以降のSafariで、ホーム画面に追加したWebアプリ**。タブで開いても動くが、基準はホーム画面から起動した状態。
ネイティブらしさは、OSの仕組みにそのまま乗ることで作る：文書のスクロール、システムフォント、`<dialog>`、`popover`、共有シート、パスキー。

## Rules

### head とマニフェスト

- ビューポートは `width=device-width, initial-scale=1, viewport-fit=cover`。拡大を禁止しない（Obligation）。
- `theme-color` はライトとダークで2つ（値は `--sky-1`）。`apple-mobile-web-app-status-bar-style` は `black-translucent`（空がステータスバーの下まで続く）。
- `manifest.webmanifest`：`"display": "standalone"`、`"lang": "ja"`、`"name"`・`"short_name"` は「リレー」、`id` と `start_url` は `/#/`。
  あわせて `<meta name="apple-mobile-web-app-title" content="リレー">`。

### アプリアイコン

- 元の絵は `.ghost/materials/app-icon-source.jpg`（1024×1024、白い地に粘土の空色の四角と雲）。描き直さず、色も変えない。アプリの中の画面で見せる絵（`art-*`）は、元の絵を縮めるだけ。
- ホーム画面とタブのアイコンは、白い地を残さず、粘土の色を端まで（オーナーの依頼、2026-12-23）。元の絵の粘土の地を端まで延ばした
  `.ghost/materials/app-icon-square.jpg` と、引きにして被写体を安全な円に収めた `app-icon-maskable.jpg` から書き出す。被写体は描き直さない。
- `scripts/build-icons.py` で書き出す：`apple-touch-icon` 180px、32px、192px・512px（`any`）、512px の maskable。
- 角丸は付けない（OSが付ける）。地は透過にしない。
- 起動画面の地は `--sky-1`。

### 画面とスクロール

- 高さは `100dvh` と `env(safe-area-inset-*)`。スクロールするのは文書（`body`）。
- 押せる要素は `-webkit-tap-highlight-color: transparent` と `touch-action: manipulation`。
- ホームのスクロール位置は、編集や一覧の画面から戻ったら元に戻す。戻り方は `foundation.motion`。
- 画面は URL のハッシュで開ける（`#/`、`#/list/10002`、`#/photos`、`#/notes`、`#/backup`、`#/events/reactions`・`other`・`lists`・`deletions`）。スワイプで戻れる。

### データとオフライン

- 最後に読んだリスト、プロフィール、写真と投稿の一覧は、鍵（公開鍵）ごとに `localStorage`／IndexedDB に置く。
  起動したら、まず保存したものを出し（500ms以内）、それからリレーに取りに行く。
- 保管した自分のイベント（`flow.backup`）は IndexedDB の `relay-vault`（`events`、`meta`、v2 から見つかったリレーの `seen`）。localStorage には入りきらない。
- Service Worker で骨組み（HTML、CSS、JS、アイコン）をキャッシュする。骨組みを変えたらキャッシュ名を上げる。
- リレーの状態は `visibilitychange` と `pageshow` で確かめ直す（前回から1分以上たっていれば）。

### 共有とURL

- コピーは `navigator.clipboard.writeText()`。コピーしたら、その場に「コピーしました」と短く出す。
- シートは `<dialog>` と `showModal()`、メニューは `popover`。
- Safariのタブで開いている（`navigator.standalone !== true`）ときは、ホームのカードの並びの最下部に一度だけ「Safariの共有メニューから「ホーム画面に追加」すると、データが消えにくくなります。」を出す（閉じたら二度と出さない。オーナーの決定、2026-12-22。`foundation.family`）。

### 検索のマイク（オーナーの依頼、2026-12-29）

- 検索欄の右端にマイクを置く。iPhone だけ。パソコンと、聞き取り（`SpeechRecognition`）のない iPhone には出さない。検索のほかの入力欄には置かず、iOSのキーボードのマイクに任せる。
- 押すと iPhone の聞き取りで、話した言葉を欄に入れ、打ったときと同じに絞り込む。2秒とだえたら終わる。もう一度押しても終わる。入れるだけで、確定や送信はしない。
- 聞いているあいだは、マイクの円を `--tint` で塗り、欄の薄い字を「聞いています」にする。何も聞こえなければ「聞き取れません」、許可がなければ「使えません」と出し、前の言葉に戻す。
- iOS 27 には、2回目から黙る不具合がある（WebKit 326069・321436・331739）。黙ったあとは、マイクを押すと欄を開き、キーボードのマイクで話せるようにする。アプリを開き直すと、また聞き取りから試す。
- 声は、iPhone の中で聞き取れないとき、Apple に送られることがある。@twig には届かない。
- 部品は `src/lib/dictate.ts`。検索のある5つのアプリ（連絡先・メッセージ・ポスト・カレンダー・リレー）で同じ中身にする。
- ページのヘッダー（CSP）は `vercel.json`。スクリプトは自分のものだけ、つなぐ先は `wss:` と `https:`、手元のリレー（`localhost`）、写真は `https:`。読み込むものやつなぐ先を増やすときは、ここも直す。

## Never

- `alert()`・`confirm()`・`prompt()` を使わない。代わりに、`<dialog>` のシート。
- `user-scalable=no` や `maximum-scale` で入力時の拡大を防がない。代わりに、入力欄の文字を16px相当以上に。
- `beforeinstallprompt` を前提にしない。代わりに、共有メニューの「ホーム画面に追加」。
