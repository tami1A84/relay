// 保管庫の画面（#/backup、flow.backup）。
// 自分のイベントを集めて端末に保管し、ファイルに書き出し、リレーへ送り直す。

import { append, button, h, saveFile } from '../lib/dom'
import { fullTime, relayLabel, shortNpub } from '../lib/format'
import { countByGroup, groupOf, toJsonl } from '../lib/backup'
import { icon } from '../lib/icons'
import { archive, collect, loadArchive, resultText, sendTo } from '../lib/archive'
import { entriesOf, state } from '../lib/store'
import { errorSheet, openSheet, toast, topbar } from './common'
import type { BroadcastResult } from '../lib/relays'

const n = (x: number) => x.toLocaleString('ja-JP')

export function archiveScreen(rerender: () => void): HTMLElement {
  if (!archive.loaded || archive.pubkey !== state.me) void loadArchive()
  const busy = !!archive.busy
  const c = countByGroup(archive.events, state.blossomServers)

  const collectButton = button({ class: 'primary', disabled: busy }, 'リレーから集める')
  collectButton.addEventListener('click', async () => {
    try {
      const r = await collect()
      toast(r.added ? `${n(r.added)}件を足しました` : '新しいものはありませんでした')
    } catch {
      errorSheet('集められませんでした。もう一度お試しください。')
    } finally {
      rerender()
    }
  })

  const exportButton = button(
    {
      class: 'secondary',
      disabled: busy || !archive.events.length,
      onclick: () => {
        const day = new Date().toISOString().slice(0, 10).replaceAll('-', '')
        const name = `relay-events-${shortNpub(state.me!).replace('…', '-')}-${day}.jsonl`
        saveFile(new File([toJsonl(archive.events)], name, { type: 'application/x-ndjson' }))
      },
    },
    'ファイルに書き出す',
  )

  // 内訳は、それぞれの一覧の件数（写真のある投稿は、投稿と写真の両方に数える）。押すとその一覧が開く
  const photoPosts = archive.events.filter((e) => e.kind === 1 && groupOf(e, state.blossomServers) === 'pictures').length
  const rows: [string, number, string][] = [
    ['投稿', c.notes + photoPosts, '#/notes'],
    ['写真', c.pictures, '#/photos'],
    ['リアクション・リポスト', c.reactions, '#/events/reactions'],
    ['プロフィール・リスト', c.lists, '#/events/lists'],
    ['削除の依頼', c.deletions, '#/events/deletions'],
    ['そのほか', c.other, '#/events/other'],
  ]
  const breakdown = rows.some(([, v]) => v)
    ? h(
        'ul',
        { class: 'group link-list', 'aria-label': '内訳' },
        rows
          .filter(([, v]) => v)
          .map(([k, v, href]) =>
            h(
              'li',
              {},
              h('a', { class: 'link-row', href }, h('span', { class: 'link-label' }, k), h('span', { class: 'link-value' }, `${n(v)}件`), icon('chevron')),
            ),
          ),
      )
    : null
  const missing = archive.asked.filter((u) => !archive.answered.includes(u))
  const summary = h(
    'div',
    { class: 'group facts-group' },
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, '保管した件数'),
      h('dd', {}, archive.loaded ? `${n(archive.events.length)}件` : ''),
      archive.collectedAt ? [h('dt', {}, '最後に集めた日時'), h('dd', {}, fullTime(archive.collectedAt))] : [],
      // 「見つかった」は、自分のイベントを1件以上返したリレー。返さなかったリレーは名前を出す（つながらないか、持っていない）
      archive.asked.length ? [h('dt', {}, '見つかったリレー'), h('dd', {}, `${archive.answered.length}/${archive.asked.length}`)] : [],
      missing.length ? [h('dt', {}, '見つからなかったリレー'), h('dd', { class: 'mono' }, missing.map(relayLabel).join('、'))] : [],
      archive.stopped.length ? [h('dt', {}, '途中までのリレー'), h('dd', { class: 'mono' }, archive.stopped.map(relayLabel).join('、'))] : [],
    ),
  )

  // 送り先：自分の 10002 のリレー。押したものにだけ送る
  const targets = entriesOf(10002).map((e) => e.url)
  const sendRows = targets.map((url) => {
    const r = archive.results.find((x) => x.url === url)
    return h(
      'li',
      { class: 'send-row' },
      h('div', { class: 'send-main' }, h('span', { class: 'relay-url mono' }, relayLabel(url)), r ? h('span', { class: 'send-result' }, resultText(r)) : null),
      button(
        {
          class: 'pill',
          disabled: busy || !archive.events.length,
          'aria-label': `${relayLabel(url)}に送る`,
          onclick: async () => {
            try {
              await sendTo([url])
            } catch {
              errorSheet('送れませんでした。もう一度お試しください。')
            } finally {
              rerender()
            }
          },
        },
        '送る',
      ),
    )
  })

  return h(
    'div',
    { class: 'screen editor archive' },
    topbar({ back: true, title: 'バックアップ' }),
    h(
      'main',
      { class: 'editor-main' },
      summary,
      breakdown,
      h('p', { class: 'busy-line', role: 'status', 'aria-live': 'polite' }, archive.busy?.text ?? ''),
      collectButton,
      exportButton,
      targets.length
        ? h(
            'section',
            { class: 'editor-section', 'aria-label': 'リレーに送る' },
            h('h2', { class: 'section-label' }, 'リレーに送る'),
            h('ul', { class: 'group' }, sendRows),
          )
        : null,
    ),
  )
}

/** リレーリストの保存で、新しいリレーが入ったとき：これまでのイベントも送るか（flow.backup）。 */
export function chooseBroadcast(added: string[]): Promise<'send' | 'list' | null> {
  const s = openSheet({ label: '新しいリレーへの送信' })
  let choice: 'send' | 'list' | null = null
  s.body.append(
    h('p', { class: 'sheet-message' }, `新しいリレー ${added.length}件に、これまでの投稿や写真、リストも送ります。`),
    h('ul', { class: 'found-list' }, added.map((u) => h('li', { class: 'mono' }, relayLabel(u)))),
    button({ class: 'primary', onclick: () => ((choice = 'send'), s.close()) }, '保存して送る'),
    button({ class: 'secondary', onclick: () => ((choice = 'list'), s.close()) }, 'リストだけ保存'),
    button({ class: 'text-button', onclick: () => s.close() }, 'キャンセル'),
  )
  return s.closed.then(() => choice)
}

/** 集めて・保存して・送るあいだの1行（閉じるボタンなし。終わったら閉じる）。 */
export function progressSheet(): { close: () => void } {
  const s = openSheet({ label: '送っています' })
  const line = h('p', { class: 'sheet-message', role: 'status', 'aria-live': 'polite' }, '')
  s.body.append(line)
  s.dialog.addEventListener('cancel', (e) => e.preventDefault())
  const timer = setInterval(() => {
    line.textContent = archive.busy?.text ?? 'リストを保存しています'
  }, 250)
  line.textContent = archive.busy?.text ?? ''
  return {
    close: () => {
      clearInterval(timer)
      s.close()
    },
  }
}

/** 送った結果（リレーごと）。 */
export function resultsSheet(results: BroadcastResult[], note: string | null = null) {
  const s = openSheet({ title: '新しいリレーへの送信' })
  append(s.body, [
    note ? h('p', { class: 'sheet-message' }, note) : null,
    results.length
      ? h(
          'ul',
          { class: 'found-list' },
          results.map((r) => h('li', {}, h('span', { class: 'mono' }, relayLabel(r.url)), h('br'), resultText(r))),
        )
      : null,
    button({ class: 'secondary', onclick: () => s.close() }, 'OK'),
  ])
}
