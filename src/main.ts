// 起動と画面の切り替え。画面はハッシュで開ける（#/、#/list/10002、#/photos、#/notes、#/backup、#/events/reactions など）。

import './app.css'
import './desktop.css'
import { deskMode, onDeskChange } from './lib/desk'
import { h, replaceChildren } from './lib/dom'
import { check, onHealth } from './lib/health'
import { followKeyboard } from './lib/keyboard'
import { currentPubkey, signOut } from './lib/keys'
import { watchOtherTabs } from './lib/other-tab'
import { listMeta, RELAY_SCREEN, type ListKind } from './lib/lists'
import { nav, noteRoute, scrollFor } from './lib/nav'
import { allListedRelays, forget, loadEvents, refreshLists, start, state, subscribe } from './lib/store'
import { confirmSheet, fillStatus } from './ui/common'
import { clearDrafts, editorScreen } from './ui/editor'
import { clearProfileDraft, profileScreen } from './ui/profile'
import { eventsScreen, resetShown } from './ui/events'
import { homeScreen } from './ui/home'
import { archiveScreen } from './ui/archive'
import { sideNav } from './ui/side'
import { startShortcuts } from './lib/shortcuts'
import { resetArchive } from './lib/archive'
import { clearVault } from './lib/vault'
import { followSigner } from './ui/other-signin'
import { signinScreen } from './ui/signin'

const app = document.getElementById('app')!

// スクロール位置はアプリが戻す（Safari の自動の復元と重なって跳ねないように）
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'

/** 最後に描いた画面（ハッシュと名前）。ハッシュが変わったら、画面が変わった。 */
let lastRouteKey = ''
let lastRouteName: string | null = null

/**
 * ホームの画面は、データが変わっていなければ作り直さずに使い回す。
 * Safari のスワイプで戻ったとき、スワイプ中に見えていたホームと同じものがそのまま出る（写真の読み込み直しやちらつきがない）。
 */
let storeVersion = 0
let homeCache: { el: HTMLElement; version: number } | null = null

type Route =
  | { name: 'home' }
  | { name: 'relays' }
  | { name: 'profile' }
  | { name: 'list'; kind: ListKind }
  | { name: 'photos' | 'notes' }
  | { name: 'events'; group: 'reactions' | 'other' | 'lists' | 'deletions' }
  | { name: 'backup' }

function route(): Route {
  const hash = location.hash.replace(/^#/, '') || '/'
  const m = hash.match(/^\/list\/(\d+)$/)
  if (hash === '/relays') return { name: 'relays' }
  if (hash === '/profile') return { name: 'profile' }
  if (m && listMeta(Number(m[1]))) {
    const kind = Number(m[1]) as ListKind
    // 読み・書き、メッセージ、検索はリレーの画面にまとめた（古いリンクもそこへ）
    return RELAY_SCREEN.includes(kind) ? { name: 'relays' } : { name: 'list', kind }
  }
  if (hash === '/photos') return { name: 'photos' }
  if (hash === '/notes') return { name: 'notes' }
  if (hash === '/backup') return { name: 'backup' }
  const g = hash.match(/^\/events\/(reactions|other|lists|deletions)$/)
  if (g) return { name: 'events', group: g[1] as 'reactions' | 'other' | 'lists' | 'deletions' }
  return { name: 'home' }
}

// パソコンでは、ホームのほかの画面の左に、行き先を並べる（foundation.desktop）
const side = sideNav()

function arrange(screen: string | null) {
  const desk = screen !== null && deskMode() !== 'one'
  const root = document.documentElement
  if (desk) root.dataset.desk = 'two'
  else delete root.dataset.desk
  if (desk && screen !== 'home') {
    side.mark(screen!)
    if (!side.el.isConnected) app.before(side.el)
  } else side.el.remove()
}

function render() {
  if (!state.me) return
  const r = route()
  const routeKey = location.hash || '#/'
  const fresh = routeKey !== lastRouteKey
  // 画面が変わるとき（スワイプで戻ったときも）は、開いているシートを閉じてから描く
  if (fresh) for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close()
  // 同じ画面のまま、ダイアログを開いている間は作り直さない（入力やスクロールを壊さない）
  else if (document.querySelector('dialog[open]')) return
  const prevName = lastRouteName
  const y = window.scrollY
  if (fresh) noteRoute(prevName, r.name, y, lastRouteKey === '')
  if (fresh) resetShown()
  lastRouteKey = routeKey
  lastRouteName = r.name
  document.body.dataset.screen = r.name
  arrange(r.name)
  const active = document.activeElement as HTMLInputElement | null
  // 入力中の欄は、作り直したあとも同じ欄にフォーカスを戻す（data-key か data-kind で探す）
  const typing =
    active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
      ? { value: active.value, key: active.dataset.key ?? null, kind: active.dataset.kind ?? null }
      : null
  const next =
    r.name === 'relays'
      ? editorScreen({ kinds: RELAY_SCREEN, title: 'リレー', indexers: true }, render)
      : r.name === 'list'
        ? editorScreen({ kinds: [r.kind], title: listMeta(r.kind)!.title }, render)
        : r.name === 'profile'
          ? profileScreen(render)
          : r.name === 'backup'
            ? archiveScreen(render)
          : r.name === 'photos' || r.name === 'notes'
            ? eventsScreen(r.name, render)
            : r.name === 'events'
              ? eventsScreen(r.group, render)
            : homeView()
  if (app.firstChild !== next) replaceChildren(app, next)
  // 画面が変わったら：ホームは離れたときの位置、ほかは先頭。同じ画面の描き直しは、いまの位置のまま。
  // どちらも描いた直後に戻す（1コマ遅れると、先頭が一瞬見えて跳ねる）
  window.scrollTo(0, fresh ? scrollFor(prevName, r.name) : y)
  if (typing) {
    const sel = typing.key ? `[data-key="${typing.key}"]` : typing.kind ? `[data-kind="${typing.kind}"]` : null
    const again = sel ? app.querySelector<HTMLInputElement>(`input${sel}, textarea${sel}`) : null
    if (again) {
      if (!again.value && typing.value) again.value = typing.value
      again.focus()
    }
  }
}

/** ホーム：データが変わっていなければ前の画面を使い回し、状態の点だけ新しくする。 */
function homeView(): HTMLElement {
  if (homeCache && homeCache.version === storeVersion) {
    for (const el of homeCache.el.querySelectorAll<HTMLElement>('.status')) if (el.dataset.relay) fillStatus(el, el.dataset.relay)
    return homeCache.el
  }
  const el = homeScreen(onSignOut)
  homeCache = { el, version: storeVersion }
  return el
}

async function onSignOut() {
  if (!(await confirmSheet(null, 'サインアウト'))) return
  const me = state.me
  signOut()
  if (me) {
    forget(me)
    void clearVault(me).catch(() => undefined)
  }
  resetArchive()
  clearDrafts()
  clearProfileDraft()
  homeCache = null
  nav.fromHome = false
  nav.homeScroll = null
  lastRouteKey = ''
  lastRouteName = null
  arrange(null)
  location.hash = '#/'
  signinScreen(begin)
}

function begin(pubkey: string) {
  start(pubkey)
  render()
  check(allListedRelays())
  // 10002 を読んでから、そのリレーで写真と投稿を探す
  void refreshLists().then(() => {
    check(allListedRelays())
    void loadEvents()
  })
}

window.addEventListener('hashchange', () => render())

// 入力中は、読み込みの知らせで画面を作り直さない（離れたら作り直す）
let pending = false
subscribe(() => {
  storeVersion++
  const a = document.activeElement
  if (a && app.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) {
    if (pending) return
    pending = true
    a.addEventListener(
      'focusout',
      () => {
        pending = false
        setTimeout(render)
      },
      { once: true },
    )
    return
  }
  render()
})
onHealth((url) => {
  for (const el of app.querySelectorAll<HTMLElement>('.status')) if (el.dataset.relay === url) fillStatus(el, url)
})

// 戻ってきたら確かめ直す（1分以上たっていれば）
const wake = () => {
  if (document.visibilityState !== 'visible' || !state.me) return
  check(allListedRelays())
}
document.addEventListener('visibilitychange', wake)
window.addEventListener('pageshow', wake)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js')
}

followKeyboard()
followSigner()
watchOtherTabs(currentPubkey)

onDeskChange(() => render())
startShortcuts({
  // 行の並ぶ一覧だけ。写真とカードでは、↑↓ はスクロールのまま
  list: () => (app.querySelector('.note-item, .link-row') ? { area: app, rows: 'li:not([hidden]) > .note-item, .link-row' } : null),
  back: () => app.querySelector<HTMLElement>('.topbar a[aria-label="戻る"]'),
  search: () => app.querySelector<HTMLElement>('.search-form input'),
})

const me = currentPubkey()
if (me) begin(me)
else {
  replaceChildren(app, h('div'))
  signinScreen(begin)
}
