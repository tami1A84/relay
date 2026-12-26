// 画面に共通する部品：シート、確認、メニュー、その場の短い知らせ、アバター、リレーの状態の点。
// シートは <dialog> と showModal()、メニューは popover（platform.safari）。alert/confirm/prompt は使わない。

import { button, h, replaceChildren } from '../lib/dom'
import { icon } from '../lib/icons'
import { displayName, initial } from '../lib/format'
import { healthOf, infoBadges, infoOf } from '../lib/health'
import { dropPicture, keepPicture } from '../lib/pictures'
import { state } from '../lib/store'
import { goHome } from '../lib/nav'
import { isDesktop } from '../lib/desk'

export interface Sheet {
  dialog: HTMLDialogElement
  body: HTMLElement
  close: () => void
  closed: Promise<void>
}

export function openSheet(opts: { title?: string; label?: string } = {}): Sheet {
  const body = h('div', { class: 'sheet-body' })
  const dialog = h('dialog', { class: 'sheet glass', 'aria-label': opts.label ?? opts.title ?? null })
  let resolveClosed!: () => void
  const closed = new Promise<void>((r) => (resolveClosed = r))
  const close = () => dialog.close()
  if (opts.title) {
    dialog.append(
      h(
        'div',
        { class: 'sheet-head' },
        h('span', { class: 'title' }, opts.title),
        button({ class: 'round', 'aria-label': '閉じる', title: '閉じる', onclick: close }, icon('close')),
      ),
    )
  }
  dialog.append(body)
  dialog.addEventListener('close', () => {
    dialog.remove()
    resolveClosed()
  })
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    const { clientX: x, clientY: y } = e
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) close()
  })
  document.body.append(dialog)
  dialog.showModal()
  return { dialog, body, close, closed }
}

/** 確認のシート。ボタンは操作の中身を書く。 */
export function confirmSheet(message: string | null, action: string): Promise<boolean> {
  const s = openSheet({ label: action })
  let ok = false
  if (message) s.body.append(h('p', { class: 'sheet-message' }, message))
  s.body.append(
    button({ class: 'primary', onclick: () => ((ok = true), s.close()) }, action),
    button({ class: 'secondary', onclick: () => s.close() }, 'キャンセル'),
  )
  return s.closed.then(() => ok)
}

/** エラーのときだけ出す1文のシート。 */
export function errorSheet(message: string) {
  const s = openSheet({ label: message })
  s.body.append(
    h('p', { class: 'sheet-message', role: 'alert' }, message),
    button({ class: 'secondary', onclick: () => s.close() }, 'OK'),
  )
}

export type MenuEntry = { label: string; onSelect: () => void; checked?: boolean }

/** popover のメニューを、anchor の近くに開く。 */
export function openMenu(anchor: HTMLElement, entries: MenuEntry[], align: 'start' | 'end' = 'end') {
  const menu = h('div', { popover: 'auto', class: 'menu glass', role: 'menu' })
  const hasChecks = entries.some((e) => e.checked !== undefined)
  for (const e of entries)
    menu.append(
      button(
        {
          class: 'menu-item',
          role: hasChecks ? 'menuitemradio' : 'menuitem',
          'aria-checked': hasChecks ? String(!!e.checked) : null,
          onclick: () => {
            menu.hidePopover()
            e.onSelect()
          },
        },
        hasChecks ? h('span', { class: 'check' }, e.checked ? icon('check') : null) : null,
        e.label,
      ),
    )
  menu.addEventListener('toggle', (ev) => {
    if ((ev as ToggleEvent).newState === 'closed') menu.remove()
  })
  document.body.append(menu)
  const r = anchor.getBoundingClientRect()
  const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap-sm')) || 8
  menu.style.top = `${r.bottom + gap}px`
  if (align === 'start') menu.style.left = `${r.left}px`
  else menu.style.right = `${document.documentElement.clientWidth - r.right}px`
  menu.showPopover()
}

/** その場の短い知らせ（「コピーしました」「保存しました」）。 */
export function toast(text: string) {
  document.querySelector('.toast')?.remove()
  const t = h('div', { class: 'toast glass', role: 'status' }, text)
  document.body.append(t)
  setTimeout(() => t.remove(), 1800)
}

export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast('コピーしました')
  } catch {
    errorSheet('コピーできませんでした。')
  }
}

/** 自分のアバター：写真 → なければ灰色の円に頭文字。 */
export function avatar(size: 'hero' | 'bar'): HTMLElement {
  const el = h('span', { class: `avatar ${size}`, 'aria-hidden': 'true' })
  const me = state.me
  if (!me) return el
  const p = state.profile
  const fallback = () => replaceChildren(el, initial(displayName(me, p)).toUpperCase())
  if (p?.picture) {
    const url = p.picture
    const img = h('img', { src: url, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' })
    // 表示できた自分の写真は端末に残し、次はすぐ出す
    img.addEventListener('load', () => void keepPicture(url), { once: true })
    img.addEventListener(
      'error',
      () => {
        void dropPicture(url)
        fallback()
      },
      { once: true },
    )
    replaceChildren(el, img)
  } else fallback()
  return el
}

/** 状態の点と文字（flow.health）。測る前は何も書かない。 */
export function statusView(url: string): HTMLElement {
  const el = h('span', { class: 'status', 'data-relay': url })
  fillStatus(el, url)
  return el
}

export function fillStatus(el: HTMLElement, url: string) {
  const hl = healthOf(url)
  const badges = infoBadges(infoOf(url))
  const text = !hl || hl.state === 'waiting' ? '' : hl.state === 'ok' ? `${hl.ms} ms` : '応答なし'
  el.dataset.state = hl?.state ?? 'unknown'
  replaceChildren(
    el,
    badges.length ? h('span', { class: 'badges' }, badges.join('・')) : null,
    h('span', { class: 'time' }, text),
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
  )
}

/** 画面の上部のバー（戻る・タイトル・右の操作）。 */
export function topbar(opts: { back?: boolean; title?: string; right?: HTMLElement | null; brand?: boolean }) {
  return h(
    'header',
    { class: 'topbar glass' },
    opts.brand
      ? h(
          'a',
          { class: 'brand', href: '#/' },
          h('img', { src: '/icons/art-192.png', alt: '', width: 28, height: 28 }),
          h('span', {}, 'リレー'),
        )
      : opts.back
        ? h('a', { class: 'round', href: '#/', 'aria-label': '戻る', onclick: goBack }, icon('back'))
        : h('span'),
    opts.title ? h('h1', { class: 'title' }, opts.title) : h('span'),
    h('div', { class: 'topbar-right' }, opts.right ?? null),
  )
}

/** 戻る：ホームから開いたときは履歴を1つ戻り、直接開いたときはホームに置き換える（nav.ts）。 */
function goBack(e: Event) {
  e.preventDefault()
  goHome()
}

const HOME_NOTICE_KEY = 'relay:home-notice-dismissed'

/**
 * Safari のタブで開いているときだけ、ホーム画面への追加を一度だけ案内する（foundation.family、platform.safari）。
 * 閉じたら、その端末では二度と出さない。空の上なので、雲（カード）の面に載せる。
 */
export function homeScreenNotice(): HTMLElement | null {
  if (isDesktop()) return null // Safari の共有メニューの案内なので、パソコンでは出さない
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone || !window.matchMedia('(display-mode: browser)').matches) return null
  try {
    if (localStorage.getItem(HOME_NOTICE_KEY)) return null
  } catch {
    /* 保存できない環境では、案内を出すだけにする */
  }
  const notice = h(
    'aside',
    { class: 'card glass home-notice', role: 'note' },
    h('p', {}, 'Safariの共有メニューから「ホーム画面に追加」すると、データが消えにくくなります。'),
    button(
      {
        class: 'text-button',
        onclick: () => {
          try {
            localStorage.setItem(HOME_NOTICE_KEY, '1')
          } catch {
            /* 次に開いたときも案内が出るだけ */
          }
          notice.remove()
        },
      },
      '閉じる',
    ),
  )
  return notice
}
