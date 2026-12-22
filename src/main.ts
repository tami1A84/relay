// 起動と画面の切り替え。画面はハッシュで開ける（#/、#/list/10002、#/photos、#/notes）。

import './app.css'
import { h, replaceChildren } from './lib/dom'
import { check, onHealth } from './lib/health'
import { followKeyboard } from './lib/keyboard'
import { currentPubkey, signOut } from './lib/keys'
import { listMeta, RELAY_SCREEN, type ListKind } from './lib/lists'
import { allListedRelays, forget, loadEvents, refreshLists, start, state, subscribe } from './lib/store'
import { confirmSheet, fillStatus } from './ui/common'
import { clearDrafts, editorScreen } from './ui/editor'
import { clearProfileDraft, profileScreen } from './ui/profile'
import { eventsScreen } from './ui/events'
import { homeScreen } from './ui/home'
import { signinScreen } from './ui/signin'

const app = document.getElementById('app')!
const homeScroll = { y: 0 }
let lastHash = location.hash

type Route =
  | { name: 'home' }
  | { name: 'relays' }
  | { name: 'profile' }
  | { name: 'list'; kind: ListKind }
  | { name: 'photos' | 'notes' }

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
  return { name: 'home' }
}

function render() {
  if (!state.me) return
  const r = route()
  document.body.dataset.screen = r.name
  // ダイアログを開いている間は、下の画面を作り直さない（入力やスクロールを壊さない）
  if (document.querySelector('dialog[open]')) return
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
          : r.name === 'photos' || r.name === 'notes'
            ? eventsScreen(r.name, render)
            : homeScreen(onSignOut)
  replaceChildren(app, next)
  if (typing) {
    const sel = typing.key ? `[data-key="${typing.key}"]` : typing.kind ? `[data-kind="${typing.kind}"]` : null
    const again = sel ? app.querySelector<HTMLInputElement>(`input${sel}, textarea${sel}`) : null
    if (again) {
      if (!again.value && typing.value) again.value = typing.value
      again.focus()
    }
  }
}

async function onSignOut() {
  if (!(await confirmSheet(null, 'サインアウト'))) return
  const me = state.me
  signOut()
  if (me) forget(me)
  clearDrafts()
  clearProfileDraft()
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

window.addEventListener('hashchange', () => {
  const was = lastHash
  lastHash = location.hash
  sessionStorage.setItem('relay:inapp', '1')
  if (!was || was === '#/' || was === '') homeScroll.y = window.scrollY
  render()
  if (route().name === 'home') requestAnimationFrame(() => window.scrollTo(0, homeScroll.y))
  else window.scrollTo(0, 0)
})

// 入力中は、読み込みの知らせで画面を作り直さない（離れたら作り直す）
let pending = false
subscribe(() => {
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

const me = currentPubkey()
if (me) begin(me)
else {
  replaceChildren(app, h('div'))
  signinScreen(begin)
}
