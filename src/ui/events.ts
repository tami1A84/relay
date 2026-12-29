// 写真と投稿、そのほかの種類の一覧（pattern.events, flow.delete）。選んで、削除を依頼する。
// 一覧は、リレーから読んだものとバックアップで保管したものの全件。行はスクロールに合わせて足していく。

import { nip19 } from 'nostr-tools'
import { append, button, h } from '../lib/dom'
import { archive, collect, listsComplete, loadArchive } from '../lib/archive'
import { groupOf } from '../lib/backup'
import { blossomUrls, cleanBody, eventPreview, fullTime, kindName, matchesQuery, relayLabel, textWithoutImages, timeLabel } from '../lib/format'
import { tip } from '../lib/desk'
import { canDictate, dictate } from '../lib/dictate'
import { icon } from '../lib/icons'
import type { Found } from '../lib/relays'
import { entriesOf, eventsOf, loadEvents, notes, photos, requestBlobDeletion, requestDeletion, searchNotes, state } from '../lib/store'
import { confirmSheet, copy, errorSheet, openSheet, toast, topbar } from './common'
import { isUserCancel } from './signin'

const CONFIRM = 'リレーに削除を依頼します。残すリレーや、すでに受け取った人の端末からは消えないことがあります。'

/** 一覧の画面の種類（pattern.events）。写真と投稿のほかは、バックアップの内訳の分け方。 */
export type ListScreen = 'photos' | 'notes' | 'reactions' | 'other' | 'lists' | 'deletions'

const TITLES: Record<ListScreen, string> = {
  photos: '写真',
  notes: '投稿',
  reactions: 'リアクション・リポスト',
  other: 'そのほか',
  lists: 'プロフィール・リスト',
  deletions: '削除の依頼',
}
/** 削除を依頼できる一覧。プロフィールやリストは消すと困るので、削除の依頼は取り消せないので、見るだけ。 */
const DELETABLE: ListScreen[] = ['photos', 'notes', 'reactions', 'other']

export const screenTitle = (which: ListScreen) => TITLES[which]

/** 選択の状態は画面をまたいで持たない（戻ったら解除）。 */
const selection = { mode: null as null | ListScreen, ids: new Set<string>() }

/** 検索の語（画面ごと）。画面を作り直しても残す。 */
const queries: Partial<Record<ListScreen, string>> = {}
let searching = false

/** 一度に描く行の数。続きはスクロールで足す（1万件を一度に描かない）。 */
const CHUNK = 150
/** 画面ごとに、いま描いている行の数。描き直しても、スクロールした先まで描く。 */
const shownCount: Partial<Record<ListScreen, number>> = {}

/** 検索を始めたときのスクロール位置（語を消したら戻す）。 */
const searchScroll: Partial<Record<ListScreen, number>> = {}

/** 画面を開き直したら（先頭から見るので）、最初の CHUNK 行から描く。 */
export function resetShown() {
  for (const k of Object.keys(shownCount)) delete shownCount[k as ListScreen]
  for (const k of Object.keys(searchScroll)) delete searchScroll[k as ListScreen]
}

/** 一覧の絞り込みに使う文（本文。画像だけなら「写真」。そのほかは種類の名前も）。 */
function searchText(f: Found): string {
  if (f.event.kind === 1 || f.event.kind === 20)
    return textWithoutImages(f.event) || (blossomUrls(f.event, state.blossomServers).length ? '写真' : '')
  return `${kindName(f.event.kind)} ${eventPreview(f.event)}`
}

/** 画面に出す一覧（検索の語で絞ったもの）。 */
export function listFor(which: ListScreen, query = queries[which] ?? ''): Found[] {
  const all = which === 'photos' ? photos() : which === 'notes' ? notes() : eventsOf(which)
  if (!query.trim()) return all
  return all.filter((f) => matchesQuery(searchText(f), query))
}

/**
 * 検索の欄（pattern.events）。打つたびに手元の全件から絞り込み（まだ描いていない行も）、
 * 投稿では、確定したら検索リレーにも問い合わせる。
 */
function searchForm(which: ListScreen, onQuery: () => void, rerender: () => void): HTMLElement {
  const input = h('input', {
    class: 'field',
    type: 'search',
    title: tip('検索', '/'),
    enterkeyhint: 'search',
    placeholder: '検索',
    'aria-label': `${TITLES[which]}を検索`,
    'data-key': `search-${which}`,
    autocomplete: 'off',
  })
  input.value = queries[which] ?? ''
  const filter = () => {
    if ((queries[which] ?? '') === input.value) return
    queries[which] = input.value
    onQuery()
  }
  // 日本語の変換中は絞り込まない（確定してから）
  input.addEventListener('input', (e) => {
    if (!(e as InputEvent).isComposing) filter()
  })
  input.addEventListener('compositionend', filter)
  const mic = canDictate() ? button({ class: 'mic' }, icon('mic')) : null
  if (mic) dictate(input, mic, `search-${which}`)
  const form = h('form', { class: 'search-form group', role: 'search' }, icon('search'), input, mic)
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    filter()
    input.blur()
    const q = queries[which] ?? ''
    if (which !== 'notes' || !q.trim() || searching || !entriesOf(10007).length) return
    searching = true
    form.classList.add('busy')
    try {
      await searchNotes(q)
    } finally {
      searching = false
      form.classList.remove('busy')
      rerender()
    }
  })
  return form
}

/** 全件を読むボタン：バックアップと同じく、自分のイベントをリレーから集めて端末に保管する（flow.backup）。 */
function collectAll(rerender: () => void): HTMLElement {
  const busy = !!archive.busy
  return h(
    'div',
    { class: 'collect-all' },
    button(
      {
        class: 'secondary more',
        disabled: busy,
        onclick: async () => {
          try {
            const r = await collect()
            toast(r.added ? `${r.added.toLocaleString('ja-JP')}件を足しました` : '新しいものはありませんでした')
          } catch {
            errorSheet('読み込めませんでした。もう一度お試しください。')
          } finally {
            rerender()
          }
        },
      },
      busy ? '読み込み中' : 'すべて読み込む',
    ),
    busy ? h('p', { class: 'busy-line', role: 'status', 'aria-live': 'polite' }, archive.busy?.text ?? '') : null,
  )
}

export function eventsScreen(which: ListScreen, rerender: () => void): HTMLElement {
  if (selection.mode !== which) {
    selection.mode = null
    selection.ids.clear()
  }
  const selecting = selection.mode === which
  const deletable = DELETABLE.includes(which)
  if (!state.eventsLoaded) void loadEvents()
  if (!archive.loaded) void loadArchive()
  const total = (which === 'photos' ? photos() : which === 'notes' ? notes() : eventsOf(which)).length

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

  // 選択の数とバーは、その場で書き換える（行を選ぶたびに一覧を描き直さない）
  const countEl = h('span', { class: 'select-count' })
  const askButton = button({ class: 'pill danger', onclick: () => void askDeletion([...selection.ids], rerender) })
  const updateBar = () => {
    const n = selection.ids.size
    countEl.textContent = n ? `${n.toLocaleString('ja-JP')}件を選択` : '項目を選択'
    askButton.textContent = `削除を依頼（${n}）`
    askButton.disabled = !n
  }
  updateBar()

  const pick = (f: Found, el: HTMLElement) => {
    if (selecting) {
      const on = !selection.ids.has(f.event.id)
      if (on) selection.ids.add(f.event.id)
      else selection.ids.delete(f.event.id)
      el.classList.toggle('chosen', on)
      el.setAttribute('aria-pressed', String(on))
      const mark = el.querySelector('.checkmark')
      if (mark) {
        mark.classList.toggle('on', on)
        mark.replaceChildren(...(on ? [icon('check')] : []))
      }
      updateBar()
    } else detailSheet(f, rerender)
  }

  const body = which === 'photos' ? h('div', { class: 'grid' }) : h('ul', { class: 'group notes' })
  const row = (f: Found) =>
    which === 'photos' ? tile(f, selecting, pick) : which === 'notes' ? noteRow(f, selecting, pick) : eventRow(f, selecting, pick)
  const empty = h('p', { class: 'footnote', hidden: true }, '該当なし')
  const tail = h('div', { class: 'list-tail' })

  /** 一覧を描く：最初の CHUNK 行（前にスクロールした先まで）。続きは、末尾が見えたら足す。 */
  const draw = (keepShown: boolean) => {
    const items = listFor(which)
    const q = (queries[which] ?? '').trim()
    let n = Math.min(items.length, Math.max(CHUNK, keepShown && !q ? (shownCount[which] ?? 0) : 0))
    body.replaceChildren(...items.slice(0, n).map(row))
    body.hidden = !items.length
    empty.hidden = !q || items.length > 0
    const more = () => {
      if (n >= items.length) return
      const next = Math.min(items.length, n + CHUNK)
      append(body, items.slice(n, next).map(row))
      n = next
      if (!q) shownCount[which] = n
      paintTail()
    }
    const paintTail = () => {
      observer?.disconnect()
      if (n >= items.length) return tail.replaceChildren()
      // 末尾のボタン：見えたら自動で続きを描く。読み上げでも押して続きを出せる
      const b = button({ class: 'secondary more', onclick: more }, `続きを表示（残り ${(items.length - n).toLocaleString('ja-JP')}件）`)
      tail.replaceChildren(b)
      if (typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && more(), { rootMargin: '800px 0px' })
        observer.observe(b)
      }
    }
    paintTail()
  }
  let observer: IntersectionObserver | null = null
  draw(true)

  /**
   * 検索の語が変わったとき（pattern.events）。検索の欄は上に張り付いているので、どこまでスクロールしていても打てる。
   * 絞ったら結果の先頭が見えるよう一覧の先頭へ。語を消したら、検索を始める前の位置と描いていた行数に戻す。
   */
  const onQuery = () => {
    const q = (queries[which] ?? '').trim()
    if (q && searchScroll[which] === undefined) searchScroll[which] = window.scrollY
    draw(!q)
    if (q) {
      if (window.scrollY > 0) window.scrollTo(0, 0)
    } else if (searchScroll[which] !== undefined) {
      window.scrollTo(0, searchScroll[which]!)
      delete searchScroll[which]
    }
  }
  const search = which !== 'photos' && total ? searchForm(which, onQuery, rerender) : null

  // 全件そろうのは、バックアップで集めたあと（それまでは新しいものから、リレーごとに読んだぶん）
  // 写真と投稿は、リレーから終わりまで読めていれば全件。そのほかは、集めるまで手元にない
  const needCollect = which === 'photos' || which === 'notes' ? !listsComplete() : !archive.collectedAt
  const footer = archive.busy?.kind === 'collect' || (archive.loaded && needCollect) ? collectAll(rerender) : null
  const countLine = total ? h('p', { class: 'list-count' }, `${total.toLocaleString('ja-JP')}件${listsComplete() ? '' : '以上'}`) : null

  const bar =
    selecting && deletable ? h('footer', { class: 'selectbar glass' }, countEl, askButton) : null

  return h(
    'div',
    { class: `screen events${selecting ? ' selecting' : ''}` },
    topbar({ back: true, title: TITLES[which], right: total && deletable ? toggleSelect : null }),
    h('main', { class: 'events-main' }, search, body, empty, tail, countLine, footer),
    bar,
  )
}

/** そのイベントが出る一覧（写真の画面に出る kind:1 は、投稿の一覧にも出る）。 */
function screenOf(f: Found): ListScreen {
  const g = groupOf(f.event, state.blossomServers)
  return g === 'pictures' ? 'photos' : g
}

function deletedBadge(f: Found) {
  return state.deleted.has(f.event.id) ? h('span', { class: 'requested' }, '依頼済み') : null
}

type Pick = (f: Found, el: HTMLElement) => void

function tile(f: Found, selecting: boolean, pick: Pick): HTMLElement {
  const url = blossomUrls(f.event, state.blossomServers)[0]
  const chosen = selection.ids.has(f.event.id)
  const el: HTMLElement = button(
    {
      class: `tile${chosen ? ' chosen' : ''}`,
      'aria-label': `${fullTime(f.event.created_at)}の写真`,
      'aria-pressed': selecting ? String(chosen) : null,
      onclick: () => pick(f, el),
    },
    url ? h('img', { src: url, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : null,
    deletedBadge(f),
    selecting ? h('span', { class: `checkmark${chosen ? ' on' : ''}`, 'aria-hidden': 'true' }, chosen ? icon('check') : null) : null,
  )
  return el
}

function noteRow(f: Found, selecting: boolean, pick: Pick): HTMLElement {
  const text = textWithoutImages(f.event)
  const pics = blossomUrls(f.event, state.blossomServers).length
  return listRow(f, selecting, pick, cleanBody(text, 600) || (pics ? '写真' : ''), [pics ? `・写真 ${pics}` : ''])
}

/** そのほかの一覧の行：種類の名前と本文、日時、見つかったリレーの数。 */
function eventRow(f: Found, selecting: boolean, pick: Pick): HTMLElement {
  const preview = eventPreview(f.event)
  return listRow(f, selecting, pick, preview ? `${kindName(f.event.kind)}：${preview}` : kindName(f.event.kind), [])
}

function listRow(f: Found, selecting: boolean, pick: Pick, text: string, extra: string[]): HTMLElement {
  const chosen = selection.ids.has(f.event.id)
  const el: HTMLElement = button(
    {
      class: `note-item${chosen ? ' chosen' : ''}`,
      'aria-pressed': selecting ? String(chosen) : null,
      onclick: () => pick(f, el),
    },
    selecting ? h('span', { class: `checkmark${chosen ? ' on' : ''}`, 'aria-hidden': 'true' }, chosen ? icon('check') : null) : null,
    h(
      'span',
      { class: 'note-main' },
      h('span', { class: 'note-text' }, text),
      h(
        'span',
        { class: 'note-meta' },
        timeLabel(f.event.created_at),
        ...extra,
        f.relays.length ? `・リレー ${f.relays.length}` : '',
        deletedBadge(f),
      ),
    ),
  )
  return h('li', {}, el)
}

function detailSheet(f: Found, rerender: () => void) {
  const s = openSheet({ title: fullTime(f.event.created_at) })
  const deletable = DELETABLE.includes(screenOf(f))
  const urls = blossomUrls(f.event, state.blossomServers)
  const servers = [...new Set(urls.map((u) => new URL(u).origin))]
  const text =
    f.event.kind === 20 ? f.event.content : f.event.kind === 1 ? textWithoutImages(f.event) : eventPreview(f.event)
  append(s.body, [
    urls.length
      ? h(
          'div',
          { class: 'detail-images' },
          urls.slice(0, 4).map((u) => h('img', { src: u, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' })),
        )
      : null,
    text ? h('p', { class: 'detail-text' }, cleanBody(text)) : null,
    f.event.kind !== 1 && f.event.kind !== 20 ? h('p', { class: 'detail-kind' }, kindName(f.event.kind)) : null,
    f.relays.length ? h('h3', { class: 'section-label' }, `見つかったリレー ${f.relays.length}`) : null,
    f.relays.length ? h('ul', { class: 'found-list' }, f.relays.map((r) => h('li', { class: 'mono' }, relayLabel(r)))) : null,
    servers.length
      ? h(
          'div',
          {},
          h('h3', { class: 'section-label' }, `Blossom サーバー ${servers.length}`),
          h('ul', { class: 'found-list' }, servers.map((o) => h('li', { class: 'mono' }, o.replace(/^https:\/\//, '')))),
        )
      : null,
    state.deleted.has(f.event.id) ? h('p', { class: 'footnote' }, '削除を依頼済みです。') : null,
    button(
      { class: 'secondary', onclick: () => void copy(`nostr:${nip19.neventEncode({ id: f.event.id, relays: f.relays.slice(0, 2), author: f.event.pubkey, kind: f.event.kind })}`) },
      'リンクをコピー',
    ),
    deletable
      ? button(
          {
            class: 'secondary destructive',
            onclick: async () => {
              s.close()
              await askDeletion([f.event.id], rerender)
            },
          },
          '削除を依頼',
        )
      : null,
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
