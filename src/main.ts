// 起動と画面の切り替え。画面はハッシュで開ける（#/、#/list/10002、#/photos、#/notes）。

import './app.css'
import { h, replaceChildren } from './lib/dom'
import { check, onHealth } from './lib/health'
import { currentPubkey, signOut } from './lib/keys'
import { listMeta, type ListKind } from './lib/lists'
import { allListedRelays, forget, loadEvents, refreshLists, start, state, subscribe } from './lib/store'
import { confirmSheet, fillStatus } from './ui/common'
import { clearDrafts, editorScreen } from './ui/editor'
import { eventsScreen } from './ui/events'
import { homeScreen } from './ui/home'
import { signinScreen } from './ui/signin'

const app = document.getElementById('app')!
const homeScroll = { y: 0 }
let lastHash = location.hash

function route(): { name: 'home' } | { name: 'list'; kind: ListKind } | { name: 'photos' | 'notes' } {
  const hash = location.hash.replace(/^#/, '') || '/'
  const m = hash.match(/^\/list\/(\d+)$/)
  if (m && listMeta(Number(m[1]))) return { name: 'list', kind: Number(m[1]) as ListKind }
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
  const typing = active?.tagName === 'INPUT' ? { value: active.value, placeholder: active.placeholder } : null
  const next =
    r.name === 'list'
      ? editorScreen(r.kind, render)
      : r.name === 'photos' || r.name === 'notes'
        ? eventsScreen(r.name, render)
        : homeScreen(onSignOut)
  replaceChildren(app, next)
  if (typing) {
    const again = app.querySelector<HTMLInputElement>(`input[placeholder="${typing.placeholder}"]`)
    if (again && typing.value) {
      again.value = typing.value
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
  location.hash = '#/'
  signinScreen(begin)
}

function begin(pubkey: string) {
  start(pubkey)
  render()
  void refreshLists().then(() => check(allListedRelays()))
  check(allListedRelays())
  void loadEvents()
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

subscribe(render)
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

const me = currentPubkey()
if (me) begin(me)
else {
  replaceChildren(app, h('div'))
  signinScreen(begin)
}
