// リストの編集（pattern.editor, flow.publish）。保存は「保存」を押したときだけ。
// リレーの画面（#/relays）は、読み・書き（10002）、メッセージの受信用（10050）、検索（10007）の欄と、
// インデクサーの欄を1画面にまとめる。

import type { Event } from 'nostr-tools'
import { append, button, h } from '../lib/dom'
import { fullTime, relayLabel, relayUrl } from '../lib/format'
import { check, healthOf, infoOf } from '../lib/health'
import { icon } from '../lib/icons'
import { listMeta, markLabel, parseList, sameEntries, type Entry, type ListKind } from '../lib/lists'
import { DEFAULT_INBOX, indexers, saveIndexers } from '../lib/relays'
import { ConflictError, eventRelays, saveList, state } from '../lib/store'
import { confirmSheet, copy, errorSheet, openMenu, openSheet, statusView, toast, topbar } from './common'
import { addedRelays } from '../lib/backup'
import { archive, collect, sendTo } from '../lib/archive'
import { chooseBroadcast, progressSheet, resultsSheet } from './archive'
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

const isDirty = (d: Draft) => !sameEntries(d.entries, parseList(d.kind, d.base))

/** インデクサーの下書き（この端末の一覧。「保存」を押すまで保存しない）。 */
let indexerDraft: string[] | null = null
const indexerDrafts = (): string[] => (indexerDraft ??= [...indexers()])
const indexersDirty = () => indexerDraft !== null && !sameUrls(indexerDraft, indexers())
const sameUrls = (a: string[], b: string[]) => a.length === b.length && a.every((u, i) => u === b[i])

export function editorScreen(
  opts: { kinds: ListKind[]; title: string; indexers?: boolean },
  rerender: () => void,
): HTMLElement {
  const ds = opts.kinds.map(draftOf)
  const many = ds.length > 1
  check([...ds.flatMap((d) => d.entries.map((e) => e.url)), ...(opts.indexers ? indexerDrafts() : [])])

  const save = button({ class: 'pill primary-pill', disabled: !ds.some(isDirty) && !(opts.indexers && indexersDirty()) }, '保存')
  save.addEventListener('click', async () => {
    const dirty = ds.filter(isDirty)
    const emptied = dirty.filter((d) => !d.entries.length)
    const idxEmptied = !!opts.indexers && indexersDirty() && !indexerDrafts().length
    if (emptied.length || idxEmptied) {
      const names = [
        ...emptied.map((d) => (many ? `「${listMeta(d.kind)!.section}」` : '')),
        ...(idxEmptied ? ['「インデクサー」'] : []),
      ].join('')
      if (!(await confirmSheet(null, `${names}すべて削除して保存`))) return
    }
    // 読み・書き（10002）に新しいリレーが入るなら、これまでのイベントも送るか聞く（flow.backup）
    const nip65 = dirty.find((d) => d.kind === 10002)
    const added = nip65 ? addedRelays(parseList(10002, nip65.base).map((e) => e.url), nip65.entries.map((e) => e.url)) : []
    let broadcastTo: string[] = []
    if (added.length) {
      const choice = await chooseBroadcast(added)
      if (!choice) return
      if (choice === 'send') broadcastTo = added
    }
    save.disabled = true
    save.textContent = '保存中'
    let saved = 0
    const progress = broadcastTo.length ? progressSheet() : null
    let collectFailed = false
    try {
      // リストを変える前に、いまのリレー（外すリレーも含む）から自分のイベントを集めて保管する
      if (broadcastTo.length) {
        try {
          await collect(eventRelays())
        } catch {
          collectFailed = true
        }
      }
      // Face IDは SDK のキャッシュ（60秒）のあいだ1回で済む
      for (const d of dirty) {
        const n = await saveList(d.kind, d.entries, d.base)
        if (!n) throw new Error('not saved')
        drafts.delete(d.kind)
        saved++
      }
      if (opts.indexers && indexersDirty()) {
        saveIndexers(indexerDrafts())
        indexerDraft = null
        saved++
      }
      if (broadcastTo.length) {
        if (!archive.events.length) {
          progress?.close()
          resultsSheet([], 'リストを保存しました。まだ何も保管していないので、新しいリレーには送りませんでした。')
        } else {
          const results = await sendTo(broadcastTo)
          progress?.close()
          resultsSheet(results, collectFailed ? 'リストを保存しました。いまのリレーから集められなかったので、前に保管した分を送りました。' : 'リストを保存しました。')
        }
      } else toast('保存しました')
    } catch (e) {
      progress?.close()
      if (e instanceof ConflictError) {
        for (const d of dirty) if (!drafts.get(d.kind) || d === drafts.get(d.kind)) drafts.delete(d.kind)
        errorSheet('ほかのアプリで更新されています。読み込み直しました。')
      } else if (!isUserCancel(e))
        errorSheet(
          saved ? '一部しか保存できませんでした。もう一度お試しください。' : '保存できませんでした。もう一度お試しください。',
        )
    } finally {
      progress?.close()
      rerender()
    }
  })

  const newest = ds.map((d) => d.base?.created_at ?? 0).reduce((a, b) => Math.max(a, b), 0)

  return h(
    'div',
    { class: 'screen editor' },
    topbar({ back: true, title: opts.title, right: save }),
    h(
      'main',
      { class: 'editor-main' },
      ds.map((d) => section(d, many, rerender)),
      opts.indexers ? indexerSection(rerender) : null,
      newest ? h('p', { class: 'footnote' }, `最終更新 ${fullTime(newest)}`) : null,
    ),
  )
}

function section(d: Draft, labeled: boolean, rerender: () => void): HTMLElement {
  const { kind } = d
  const meta = listMeta(kind)!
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
    'aria-label': `${meta.section ?? meta.title}に足すリレーのURL`,
    'data-kind': kind,
  })
  const error = h('p', { class: 'field-error', role: 'alert' })
  const add = (raw: string) => {
    const url = relayUrl(raw)
    if (!url) return void (error.textContent = 'wss:// で始まるURLを入れてください。')
    if (d.entries.some((e) => e.url === url)) return void (error.textContent = 'すでに入っています。')
    d.entries.push({ url, read: true, write: true })
    rerender()
  }
  const form = h('form', { class: 'add-form' }, input, button({ type: 'submit', class: 'pill' }, '追加'))
  form.addEventListener('submit', (ev) => {
    ev.preventDefault()
    add(input.value)
  })

  const suggestion =
    kind === 10050 && !d.entries.length
      ? h(
          'div',
          { class: 'chips' },
          button({ class: 'chip mono', onclick: () => add(DEFAULT_INBOX) }, relayLabel(DEFAULT_INBOX)),
        )
      : null

  return h(
    'section',
    { class: 'editor-section', 'aria-label': meta.section ?? meta.title },
    labeled ? h('h2', { class: 'section-label' }, meta.section ?? meta.title) : null,
    h('div', { class: 'group' }, rows.length ? h('ul', {}, rows) : null, form),
    error,
    suggestion,
  )
}

/**
 * インデクサー：このアプリがプロフィールとリストを探しに行くリレー。この端末だけに保存する（flow.publish）。
 * 公開はしない（ほかのアプリに見せるリストには入れない）。
 */
function indexerSection(rerender: () => void): HTMLElement {
  const list = indexerDrafts()
  const input = h('input', {
    class: 'field mono',
    type: 'url',
    inputmode: 'url',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'done',
    placeholder: 'wss://',
    'aria-label': 'インデクサーに足すリレーのURL',
  })
  const error = h('p', { class: 'field-error', role: 'alert' })
  const add = (raw: string) => {
    const url = relayUrl(raw)
    if (!url) return void (error.textContent = 'wss:// で始まるURLを入れてください。')
    if (list.includes(url)) return void (error.textContent = 'すでに入っています。')
    list.push(url)
    check([url])
    rerender()
  }
  const form = h('form', { class: 'add-form' }, input, button({ type: 'submit', class: 'pill' }, '追加'))
  form.addEventListener('submit', (ev) => {
    ev.preventDefault()
    add(input.value)
  })
  const rows = list.map((url, i) =>
    h(
      'li',
      { class: 'edit-row' },
      button(
        {
          class: 'round minus',
          'aria-label': `${relayLabel(url)}を外す`,
          onclick: () => (list.splice(i, 1), rerender()),
        },
        icon('minus'),
      ),
      button(
        { class: 'edit-main', onclick: () => relaySheet(url) },
        h('span', { class: 'relay-url mono' }, relayLabel(url)),
        statusView(url),
      ),
    ),
  )
  return h(
    'section',
    { class: 'editor-section', 'aria-label': 'インデクサー' },
    h('h2', { class: 'section-label' }, 'インデクサー'),
    h('div', { class: 'group' }, rows.length ? h('ul', {}, rows) : null, form),
    error,
  )
}

function row(kind: ListKind, d: Draft, e: Entry, i: number, rerender: () => void): HTMLElement {
  const remove = button(
    {
      class: 'round minus',
      'aria-label': `${relayLabel(e.url)}を外す`,
      onclick: () => (d.entries.splice(i, 1), rerender()),
    },
    icon('minus'),
  )
  const mark = kind === 10002 ? button({ class: 'mark-button' }, markLabel(e), icon('chevron', 'down')) : null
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
    button(
      { class: 'edit-main', onclick: () => relaySheet(e.url) },
      h('span', { class: 'relay-url mono' }, relayLabel(e.url)),
      statusView(e.url),
    ),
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
  if (info?.software)
    facts.push(['ソフトウェア', `${info.software.replace(/^https?:\/\//, '')}${info.version ? ` ${info.version}` : ''}`])
  if (info?.supported_nips?.length) facts.push(['対応NIP', info.supported_nips.join(', ')])
  const limits = [info?.auth_required && '要認証', info?.payment_required && '有料', info?.restricted_writes && '書き込み制限'].filter(
    Boolean,
  )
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
  indexerDraft = null
}
