// 写真と投稿（pattern.events, flow.delete）。選んで、削除を依頼する。

import { nip19 } from 'nostr-tools'
import { append, button, h } from '../lib/dom'
import { blossomUrls, cleanBody, fullTime, matchesQuery, relayLabel, textWithoutImages, timeLabel } from '../lib/format'
import { icon } from '../lib/icons'
import type { Found } from '../lib/relays'
import { entriesOf, loadEvents, notes, photos, requestBlobDeletion, requestDeletion, searchNotes, state } from '../lib/store'
import { confirmSheet, copy, errorSheet, openSheet, toast, topbar } from './common'
import { isUserCancel } from './signin'

const CONFIRM = 'リレーに削除を依頼します。残すリレーや、すでに受け取った人の端末からは消えないことがあります。'

/** 選択の状態は画面をまたいで持たない（戻ったら解除）。 */
const selection = { mode: null as null | 'photos' | 'notes', ids: new Set<string>() }

/** 投稿の検索の語。画面を作り直しても残す。 */
let query = ''
let searching = false

/** 一覧の絞り込みに使う文（本文。画像だけなら「写真」）。 */
function searchText(f: Found): string {
  return textWithoutImages(f.event) || (blossomUrls(f.event, state.blossomServers).length ? '写真' : '')
}

/** 投稿の検索の欄（pattern.events）。打つたびに手元で絞り込み、確定したら検索リレーにも問い合わせる。 */
function searchForm(list: HTMLElement, empty: HTMLElement, rerender: () => void): HTMLElement {
  const input = h('input', {
    class: 'field',
    type: 'search',
    enterkeyhint: 'search',
    placeholder: '検索',
    'aria-label': '投稿を検索',
    'data-key': 'note-search',
    autocomplete: 'off',
  })
  input.value = query
  const filter = () => {
    query = input.value
    let shown = 0
    for (const li of list.querySelectorAll<HTMLElement>('li[data-text]')) {
      const ok = matchesQuery(li.dataset.text ?? '', query)
      li.hidden = !ok
      if (ok) shown++
    }
    empty.hidden = shown > 0
  }
  // 日本語の変換中は絞り込まない（確定してから）
  input.addEventListener('input', (e) => {
    if (!(e as InputEvent).isComposing) filter()
  })
  input.addEventListener('compositionend', filter)
  const form = h('form', { class: 'search-form group', role: 'search' }, icon('search'), input)
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    filter()
    input.blur()
    if (!query.trim() || searching || !entriesOf(10007).length) return
    searching = true
    form.classList.add('busy')
    try {
      await searchNotes(query)
    } finally {
      searching = false
      form.classList.remove('busy')
      rerender()
    }
  })
  queueMicrotask(filter)
  return form
}

export function eventsScreen(which: 'photos' | 'notes', rerender: () => void): HTMLElement {
  if (selection.mode !== which) {
    selection.mode = null
    selection.ids.clear()
  }
  const selecting = selection.mode === which
  const list = which === 'photos' ? photos() : notes()
  if (!state.eventsLoaded) void loadEvents()

  const toggleSelect = button(
    {
      class: 'pill',
      onclick: () => {
        selection.mode = selecting ? null : which
        selection.ids.clear()
        rerender()
      },
    },
    selecting ? 'キャンセル' : '選択',
  )

  const pick = (f: Found) => {
    if (selecting) {
      if (selection.ids.has(f.event.id)) selection.ids.delete(f.event.id)
      else selection.ids.add(f.event.id)
      rerender()
    } else detailSheet(f, rerender)
  }

  const body =
    which === 'photos'
      ? h('div', { class: 'grid' }, list.map((f) => tile(f, selecting, pick)))
      : h('ul', { class: 'group notes' }, list.map((f) => noteRow(f, selecting, pick)))
  const empty = h('p', { class: 'footnote', hidden: true }, '該当なし')
  const search = which === 'notes' && list.length ? searchForm(body, empty, rerender) : null

  const more =
    state.eventsLoaded && !state.eventsDone
      ? button(
          { class: 'secondary more', disabled: state.eventsLoading, onclick: () => void loadEvents(true) },
          state.eventsLoading ? '読み込み中' : 'さらに読み込む',
        )
      : null

  const count = selection.ids.size
  const bar = selecting
    ? h(
        'footer',
        { class: 'selectbar glass' },
        h('span', { class: 'select-count' }, count ? `${count}件を選択` : '項目を選択'),
        button(
          { class: 'pill danger', disabled: !count, onclick: () => void askDeletion([...selection.ids], rerender) },
          `削除を依頼（${count}）`,
        ),
      )
    : null

  return h(
    'div',
    { class: `screen events${selecting ? ' selecting' : ''}` },
    topbar({ back: true, title: which === 'photos' ? '写真' : '投稿', right: list.length ? toggleSelect : null }),
    h('main', { class: 'events-main' }, search, list.length ? body : null, search ? empty : null, more, which === 'photos' && list.length ? photoSources(list) : null),
    bar,
  )
}

/**
 * 写真の出どころ（flow.delete）：写真が見つかったリレーと、許可リストの Blossom サーバー。
 * リレーは見つかった写真の数の多い順。サーバーは許可リストの順、それぞれ写真の数。
 */
function photoSources(list: Found[]): HTMLElement {
  const relays = new Map<string, number>()
  const servers = new Map<string, number>(state.blossomServers.map((o) => [o, 0]))
  for (const f of list) {
    for (const r of f.relays) relays.set(r, (relays.get(r) ?? 0) + 1)
    const origins = new Set(blossomUrls(f.event, state.blossomServers).map((u) => new URL(u).origin))
    for (const o of origins) servers.set(o, (servers.get(o) ?? 0) + 1)
  }
  const relayRows = [...relays].sort((a, b) => b[1] - a[1])
  return h(
    'section',
    { class: 'sources', 'aria-label': '写真の出どころ' },
    h('h3', { class: 'section-label' }, `見つかったリレー ${relayRows.length}`),
    relayRows.length
      ? h(
          'ul',
          { class: 'found-list' },
          relayRows.map(([r, n]) => h('li', { class: 'source-row' }, h('span', {}, relayLabel(r)), countView(n))),
        )
      : h('p', { class: 'footnote' }, '未設定'),
    h('h3', { class: 'section-label' }, `Blossom サーバー ${servers.size}`),
    servers.size
      ? h(
          'ul',
          { class: 'found-list' },
          [...servers].map(([o, n]) =>
            h('li', { class: 'source-row' }, h('span', {}, o.replace(/^https:\/\//, '')), countView(n)),
          ),
        )
      : h('p', { class: 'footnote' }, '未設定'),
  )
}

function countView(n: number): HTMLElement {
  return h('span', { class: 'source-count' }, n ? `${n}枚` : 'なし')
}

function deletedBadge(f: Found) {
  return state.deleted.has(f.event.id) ? h('span', { class: 'requested' }, '依頼済み') : null
}

function tile(f: Found, selecting: boolean, pick: (f: Found) => void): HTMLElement {
  const url = blossomUrls(f.event, state.blossomServers)[0]
  const chosen = selection.ids.has(f.event.id)
  return button(
    {
      class: `tile${chosen ? ' chosen' : ''}`,
      'aria-label': `${fullTime(f.event.created_at)}の写真${chosen ? '、選択済み' : ''}`,
      'aria-pressed': selecting ? String(chosen) : null,
      onclick: () => pick(f),
    },
    url ? h('img', { src: url, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : null,
    deletedBadge(f),
    selecting ? h('span', { class: `checkmark${chosen ? ' on' : ''}`, 'aria-hidden': 'true' }, chosen ? icon('check') : null) : null,
  )
}

function noteRow(f: Found, selecting: boolean, pick: (f: Found) => void): HTMLElement {
  const chosen = selection.ids.has(f.event.id)
  const text = textWithoutImages(f.event)
  const pics = blossomUrls(f.event, state.blossomServers).length
  return h(
    'li',
    { 'data-text': searchText(f) },
    button(
      {
        class: `note-item${chosen ? ' chosen' : ''}`,
        'aria-pressed': selecting ? String(chosen) : null,
        onclick: () => pick(f),
      },
      selecting ? h('span', { class: `checkmark${chosen ? ' on' : ''}`, 'aria-hidden': 'true' }, chosen ? icon('check') : null) : null,
      h(
        'span',
        { class: 'note-main' },
        h('span', { class: 'note-text' }, cleanBody(text, 600) || (pics ? '写真' : '')),
        h(
          'span',
          { class: 'note-meta' },
          timeLabel(f.event.created_at),
          pics ? `・写真 ${pics}` : '',
          `・リレー ${f.relays.length}`,
          deletedBadge(f),
        ),
      ),
    ),
  )
}

function detailSheet(f: Found, rerender: () => void) {
  const s = openSheet({ title: fullTime(f.event.created_at) })
  const urls = blossomUrls(f.event, state.blossomServers)
  const text = f.event.kind === 20 ? f.event.content : textWithoutImages(f.event)
  append(s.body, [
    urls.length
      ? h(
          'div',
          { class: 'detail-images' },
          urls.slice(0, 4).map((u) => h('img', { src: u, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' })),
        )
      : null,
    text ? h('p', { class: 'detail-text' }, cleanBody(text)) : null,
    h('h3', { class: 'section-label' }, `見つかったリレー ${f.relays.length}`),
    h('ul', { class: 'found-list' }, f.relays.map((r) => h('li', { class: 'mono' }, relayLabel(r)))),
    state.deleted.has(f.event.id) ? h('p', { class: 'footnote' }, '削除を依頼済みです。') : null,
    button(
      { class: 'secondary', onclick: () => void copy(`nostr:${nip19.neventEncode({ id: f.event.id, relays: f.relays.slice(0, 2), author: f.event.pubkey, kind: f.event.kind })}`) },
      'リンクをコピー',
    ),
    button(
      {
        class: 'secondary destructive',
        onclick: async () => {
          s.close()
          await askDeletion([f.event.id], rerender)
        },
      },
      '削除を依頼',
    ),
  ])
}

async function askDeletion(ids: string[], rerender: () => void) {
  if (!ids.length) return
  if (!(await confirmSheet(CONFIRM, `${ids.length}件の削除を依頼`))) return
  try {
    const n = await requestDeletion(ids)
    if (!n) return errorSheet('削除を依頼できませんでした。もう一度お試しください。')
    selection.mode = null
    selection.ids.clear()
    toast('削除を依頼しました')
    const blobs = await requestBlobDeletion(ids)
    if (blobs.failed) errorSheet('画像の削除を依頼できなかったものがあります。もう一度お試しください。')
  } catch (e) {
    if (!isUserCancel(e)) errorSheet('削除を依頼できませんでした。もう一度お試しください。')
  } finally {
    rerender()
  }
}
