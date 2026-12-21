// ホーム（pattern.home）。iCloud.com の構図：空の壁紙に、プロフィールのカードと、アプリのカード。

import { button, h, replaceChildren } from '../lib/dom'
import { displayName, imageUrls, npub, relayLabel, shortNpub, textWithoutImages, timeLabel } from '../lib/format'
import { check } from '../lib/health'
import { icon } from '../lib/icons'
import { listMeta, markLabel, OWN_CARDS, RELAY_SCREEN, relaySummary, summary, type Entry, type ListKind, type ListMeta } from '../lib/lists'
import { AGGREGATORS } from '../lib/relays'
import { allListedRelays, entriesOf, loadEvents, notes, photos, refreshLists, state } from '../lib/store'
import { avatar, copy, openMenu, statusView, topbar } from './common'

const PREVIEW_ROWS = 4

export function homeScreen(onSignOut: () => void): HTMLElement {
  const me = state.me!
  const reload = button(
    {
      class: 'round',
      'aria-label': '再読み込み',
      onclick: () => {
        void refreshLists().then(() => {
          check(allListedRelays(), true)
          void loadEvents()
        })
      },
    },
    icon('reload'),
  )
  if (state.listsLoading || state.eventsLoading) reload.classList.add('busy')
  const me_ = button({ class: 'avatar-button', 'aria-label': 'アカウント' }, avatar('bar'))
  me_.addEventListener('click', () =>
    openMenu(me_, [
      { label: 'Nostr IDをコピー', onSelect: () => void copy(npub(me)) },
      { label: 'サインアウト', onSelect: onSignOut },
    ]),
  )

  const cards: HTMLElement[] = [
    profileCard(),
    relayCard(),
    photosCard(),
    notesCard(),
    ...OWN_CARDS.map((k) => listCard(listMeta(k)!)),
  ]

  return h(
    'div',
    { class: 'screen home' },
    topbar({ brand: true, right: h('div', { class: 'row-actions' }, reload, me_) }),
    h('main', { class: 'cards' }, cards),
  )
}

function profileCard(): HTMLElement {
  const me = state.me!
  const p = state.profile
  const verified = p?.nip05 && p.nip05Verified ? p.nip05.replace(/^_@/, '') : null
  return h(
    'a',
    { class: 'card profile glass', href: '#/profile', 'aria-label': `プロフィール、${displayName(me, p)}` },
    h('div', { class: 'cloud-well' }, cloudShape(), avatar('hero')),
    h('h2', { class: 'profile-name' }, displayName(me, p)),
    verified ? h('p', { class: 'profile-address' }, verified) : null,
    h('p', { class: 'profile-id mono' }, shortNpub(me)),
    h('p', { class: 'profile-plan' }, 'Nostr'),
  )
}

/** アバターの後ろの雲の窪み（アイコンの雲の輪郭）。 */
function cloudShape(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '0 0 200 130')
  svg.setAttribute('class', 'cloud')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(NS, 'path')
  path.setAttribute(
    'd',
    'M44 122c-21 0-36-14-36-32 0-17 13-30 30-32 3-24 22-42 47-42 21 0 38 12 45 30 4-1 8-2 12-2 23 0 41 17 41 39 0 21-17 39-40 39H44Z',
  )
  svg.append(path)
  return svg
}

function cardHead(iconName: string, title: string, sub: string): HTMLElement {
  return h(
    'div',
    { class: 'card-head' },
    h('span', { class: 'app-icon' }, icon(iconName)),
    h('div', { class: 'card-titles' }, h('h2', { class: 'card-title' }, title), h('p', { class: 'card-summary' }, sub)),
  )
}

function relayRow(url: string, mark: string | null): HTMLElement {
  return h(
    'li',
    { class: 'relay-row' },
    h('span', { class: 'relay-url mono' }, relayLabel(url)),
    mark ? h('span', { class: 'mark' }, mark) : null,
    statusView(url),
  )
}

function previewRows(urls: { url: string; mark: string | null }[], max: number): HTMLElement[] {
  const rows = urls.slice(0, max).map((x) => relayRow(x.url, x.mark))
  const rest = urls.length - rows.length
  if (rest > 0) rows.push(h('li', { class: 'more-row' }, `ほか ${rest}件`))
  return rows
}

/** リレーのカード：読み・書き、メッセージの受信用、検索、インデクサーの欄（pattern.home）。 */
function relayCard(): HTMLElement {
  const loaded = RELAY_SCREEN.every((k) => state.lists.has(k))
  const byKind = new Map<ListKind, Entry[]>(RELAY_SCREEN.map((k) => [k, entriesOf(k)]))
  const sub = loaded ? relaySummary(byKind.get(10002)!, byKind.get(10050)!) : ''
  const sections: HTMLElement[] = []
  for (const k of RELAY_SCREEN) {
    const entries = byKind.get(k)!
    if (!entries.length) continue
    sections.push(
      h('h3', { class: 'card-section' }, listMeta(k)!.section!),
      h(
        'ul',
        { class: 'relay-list' },
        previewRows(
          entries.map((e) => ({ url: e.url, mark: k === 10002 ? markLabel(e) : null })),
          k === 10002 ? PREVIEW_ROWS : 2,
        ),
      ),
    )
  }
  sections.push(
    h('h3', { class: 'card-section' }, 'インデクサー'),
    h('ul', { class: 'relay-list' }, previewRows(AGGREGATORS.map((url) => ({ url, mark: null })), 2)),
  )
  return h(
    'a',
    { class: 'card glass', href: '#/relays', 'data-kind': '10002' },
    cardHead('arrows', 'リレー', sub),
    h('div', { class: 'card-body' }, sections),
  )
}

function listCard(meta: ListMeta): HTMLElement {
  const entries = entriesOf(meta.kind)
  const loaded = state.lists.has(meta.kind)
  const sub = loaded ? summary(meta.kind, entries) : ''
  const rows = entries.slice(0, PREVIEW_ROWS).map((e) => relayRow(e.url, null))
  const restCount = entries.length - rows.length
  return h(
    'a',
    { class: 'card glass', href: `#/list/${meta.kind}`, 'data-kind': meta.kind },
    cardHead(meta.icon, meta.title, sub),
    rows.length
      ? h(
          'ul',
          { class: 'card-body relay-list' },
          rows,
          restCount > 0 ? h('li', { class: 'more-row' }, `ほか ${restCount}件`) : null,
        )
      : null,
  )
}

function countLabel(n: number, unit: string): string {
  if (!state.eventsLoaded) return ''
  if (!n) return 'なし'
  return state.eventsDone ? `${n}${unit}` : `${n}${unit}以上`
}

function photosCard(): HTMLElement {
  const list = photos()
  const tiles = list.slice(0, 6).map((f) => {
    const url = imageUrls(f.event)[0]
    return h(
      'span',
      { class: 'thumb' },
      url ? h('img', { src: url, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : null,
    )
  })
  return h(
    'a',
    { class: 'card glass', href: '#/photos' },
    cardHead('photo', '写真', countLabel(list.length, '枚')),
    tiles.length ? h('div', { class: 'card-body thumbs' }, tiles) : null,
  )
}

function notesCard(): HTMLElement {
  const list = notes()
  const rows = list.slice(0, 3).map((f) =>
    h(
      'li',
      { class: 'note-row' },
      h('p', { class: 'note-text' }, textWithoutImages(f.event) || (imageUrls(f.event).length ? '写真' : '')),
      h('span', { class: 'note-time' }, timeLabel(f.event.created_at)),
    ),
  )
  return h(
    'a',
    { class: 'card glass', href: '#/notes' },
    cardHead('note', '投稿', countLabel(list.length, '件')),
    rows.length ? h('ul', { class: 'card-body note-list' }, rows) : null,
  )
}

/** 状態だけ変わったときは、点と時間だけを差し替える。 */
export function refreshStatus(root: HTMLElement, url: string, fill: (el: HTMLElement, url: string) => void) {
  for (const el of root.querySelectorAll<HTMLElement>('.status')) if (el.dataset.relay === url) fill(el, url)
}

export function rebuild(root: HTMLElement, next: HTMLElement) {
  replaceChildren(root, next)
}
