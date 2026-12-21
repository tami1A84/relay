// リストの編集（pattern.editor, flow.publish）。保存は「保存」を押したときだけ。

import type { Event } from 'nostr-tools'
import { append, button, h } from '../lib/dom'
import { fullTime, relayLabel, relayUrl } from '../lib/format'
import { check, healthOf, infoOf } from '../lib/health'
import { icon } from '../lib/icons'
import { listMeta, markLabel, parseList, sameEntries, type Entry, type ListKind } from '../lib/lists'
import { DEFAULT_INBOX } from '../lib/relays'
import { ConflictError, saveList, state } from '../lib/store'
import { confirmSheet, copy, errorSheet, openMenu, openSheet, statusView, toast, topbar } from './common'
import { isUserCancel } from './signin'

interface Draft {
  kind: ListKind
  base: Event | null
  entries: Entry[]
}

const drafts = new Map<ListKind, Draft>()

/** 編集を始めたときのイベントと、その場の変更。ホームに戻っても保存するまで残す。 */
function draftOf(kind: ListKind): Draft {
  const base = state.lists.get(kind) ?? null
  let d = drafts.get(kind)
  if (!d || (d.base?.id !== base?.id && sameEntries(d.entries, parseList(kind, d.base)))) {
    d = { kind, base, entries: parseList(kind, base).map((e) => ({ ...e })) }
    drafts.set(kind, d)
  }
  return d
}

export function editorScreen(kind: ListKind, rerender: () => void): HTMLElement {
  const meta = listMeta(kind)!
  const d = draftOf(kind)
  const dirty = !sameEntries(d.entries, parseList(kind, d.base))
  check(d.entries.map((e) => e.url))

  const save = button({ class: 'pill primary-pill', disabled: !dirty }, '保存')
  save.addEventListener('click', async () => {
    if (!d.entries.length && !(await confirmSheet(null, 'すべて削除して保存'))) return
    save.disabled = true
    save.textContent = '保存中'
    try {
      const n = await saveList(kind, d.entries, d.base)
      if (!n) return errorSheet('保存できませんでした。もう一度お試しください。')
      drafts.delete(kind)
      toast('保存しました')
    } catch (e) {
      if (e instanceof ConflictError) {
        drafts.delete(kind)
        errorSheet('ほかのアプリで更新されています。読み込み直しました。')
      } else if (!isUserCancel(e)) errorSheet('保存できませんでした。もう一度お試しください。')
    } finally {
      rerender()
    }
  })

  const rows = d.entries.map((e, i) => row(kind, d, e, i, rerender))

  const input = h('input', {
    class: 'field mono',
    type: 'url',
    inputmode: 'url',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'done',
    placeholder: 'wss://',
    'aria-label': 'リレーのURL',
  })
  const error = h('p', { class: 'field-error', role: 'alert' })
  const add = (raw: string) => {
    const url = relayUrl(raw)
    if (!url) return void (error.textContent = 'wss:// で始まるURLを入れてください。')
    if (d.entries.some((e) => e.url === url)) return void (error.textContent = 'すでに入っています。')
    d.entries.push({ url, read: true, write: true })
    rerender()
  }
  const form = h(
    'form',
    { class: 'add-form' },
    input,
    button({ type: 'submit', class: 'pill' }, '追加'),
  )
  form.addEventListener('submit', (ev) => {
    ev.preventDefault()
    add(input.value)
  })

  const suggestion =
    kind === 10050 && !d.entries.length
      ? h('div', { class: 'chips' }, button({ class: 'chip mono', onclick: () => add(DEFAULT_INBOX) }, relayLabel(DEFAULT_INBOX)))
      : null

  return h(
    'div',
    { class: 'screen editor' },
    topbar({ back: true, title: meta.title, right: save }),
    h(
      'main',
      { class: 'editor-main' },
      rows.length ? h('ul', { class: 'group' }, rows) : null,
      h('div', { class: 'group add' }, form),
      error,
      suggestion,
      d.base ? h('p', { class: 'footnote' }, `最終更新 ${fullTime(d.base.created_at)}`) : null,
    ),
  )
}

function row(kind: ListKind, d: Draft, e: Entry, i: number, rerender: () => void): HTMLElement {
  const remove = button(
    { class: 'round minus', 'aria-label': `${relayLabel(e.url)}を外す`, onclick: () => (d.entries.splice(i, 1), rerender()) },
    icon('minus'),
  )
  const mark =
    kind === 10002
      ? button({ class: 'mark-button' }, markLabel(e), icon('chevron', 'down'))
      : null
  mark?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    const set = (read: boolean, write: boolean) => {
      e.read = read
      e.write = write
      rerender()
    }
    openMenu(mark, [
      { label: '読み書き', checked: e.read && e.write, onSelect: () => set(true, true) },
      { label: '読み', checked: e.read && !e.write, onSelect: () => set(true, false) },
      { label: '書き', checked: !e.read && e.write, onSelect: () => set(false, true) },
    ])
  })
  return h(
    'li',
    { class: 'edit-row' },
    remove,
    button({ class: 'edit-main', onclick: () => relaySheet(e.url) }, h('span', { class: 'relay-url mono' }, relayLabel(e.url)), statusView(e.url)),
    mark,
  )
}

/** リレーの詳細（NIP-11）。文字はすべて textContent。 */
export function relaySheet(url: string) {
  const info = infoOf(url)
  const hl = healthOf(url)
  const s = openSheet({ title: info?.name ? info.name.slice(0, 60) : relayLabel(url) })
  const facts: [string, string | HTMLElement][] = [['URL', h('span', { class: 'mono' }, url)]]
  facts.push(['状態', hl?.state === 'ok' ? `${hl.ms} ms` : hl?.state === 'down' ? '応答なし' : '確かめています'])
  if (info?.software) facts.push(['ソフトウェア', `${info.software.replace(/^https?:\/\//, '')}${info.version ? ` ${info.version}` : ''}`])
  if (info?.supported_nips?.length) facts.push(['対応NIP', info.supported_nips.join(', ')])
  const limits = [info?.auth_required && '要認証', info?.payment_required && '有料', info?.restricted_writes && '書き込み制限'].filter(Boolean)
  if (limits.length) facts.push(['制限', limits.join('・')])
  append(s.body, [
    info?.description ? h('p', { class: 'sheet-message' }, info.description) : null,
    h(
      'dl',
      { class: 'facts' },
      facts.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
    ),
    button({ class: 'secondary', onclick: () => void copy(url) }, 'URLをコピー'),
  ])
}

export function clearDrafts() {
  drafts.clear()
}

