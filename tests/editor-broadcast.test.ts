// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Event, EventTemplate, Filter } from 'nostr-tools'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'

const sk = generateSecretKey()
const me = getPublicKey(sk)
const signed = (kind: number, created_at: number, tags: string[][] = [], content = '') =>
  finalizeEvent({ kind, created_at, tags, content }, sk) as Event

const nip65 = signed(10002, 100, [
  ['r', 'wss://old.example'],
  ['r', 'wss://keep.example'],
])
const onlyOld = signed(1, 10, [], 'old だけ')
const relayData: Record<string, Event[]> = {
  'wss://old.example': [onlyOld, nip65],
  'wss://keep.example': [nip65],
}

vi.mock('../src/lib/keys', async (orig) => {
  const real = await orig<typeof import('../src/lib/keys')>()
  return { ...real, sign: vi.fn(async (t: EventTemplate) => finalizeEvent(t, sk)) }
})
vi.mock('../src/lib/relays', async (orig) => {
  const real = await orig<typeof import('../src/lib/relays')>()
  return {
    ...real,
    indexers: () => [],
    fetchReplaceables: vi.fn(async () => new Map([[10002, nip65]])),
    fetchReplaceable: vi.fn(async () => nip65),
  }
})

import { pool } from '../src/lib/relays'
import { refreshLists, start, state } from '../src/lib/store'
import { editorScreen } from '../src/ui/editor'
import { resetArchive } from '../src/lib/archive'
import { readVault } from '../src/lib/vault'

const received: Record<string, string[]> = {}
const order: string[] = []

beforeEach(async () => {
  resetArchive()
  vi.spyOn(pool, 'querySync').mockImplementation(async (relays: string[], f: Filter) => {
    order.push(`read ${relays[0]}`)
    return (relayData[relays[0]!] ?? []).filter((e) => !f.authors || f.authors.includes(e.pubkey)).slice(0, f.limit ?? 500)
  })
  vi.spyOn(pool, 'publish').mockImplementation((relays: string[], e: Event) => {
    order.push(`list ${e.kind}`)
    return relays.map(() => Promise.resolve(''))
  })
  vi.spyOn(pool, 'ensureRelay').mockImplementation(
    async (url: string) =>
      ({
        publish: async (e: Event) => {
          ;(received[url] ??= []).push(e.id)
          return ''
        },
      }) as never,
  )
  start(me)
  await refreshLists()
})

const tick = () => new Promise((r) => setTimeout(r, 0))
async function until(cond: () => boolean) {
  for (let i = 0; i < 200 && !cond(); i++) await tick()
}

describe('リレーリストを変えたら、新しいリレーに送る', () => {
  it('外すリレーから先に集めて保管し、リストを保存してから、新しいリレーに送る', async () => {
    let el = editorScreen({ kinds: [10002], title: 'リレー' }, () => {
      el.replaceWith((el = editorScreen({ kinds: [10002], title: 'リレー' }, () => {})))
    })
    document.body.append(el)
    // old.example を外して、new.example を足す
    const minus = [...el.querySelectorAll<HTMLButtonElement>('button[aria-label$="を外す"]')].find((b) =>
      b.getAttribute('aria-label')!.startsWith('old.example'),
    )!
    minus.click()
    const input = el.querySelector<HTMLInputElement>('input[data-kind="10002"]')!
    input.value = 'wss://new.example'
    input.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    const save = [...el.querySelectorAll('button')].find((b) => b.textContent === '保存')!
    save.click()
    await until(() => !!document.querySelector('dialog[open]'))
    const sheet = document.querySelector('dialog[open]')!
    expect(sheet.textContent).toContain('新しいリレー 1件に、これまでの投稿や写真、リストも送ります。')
    expect(sheet.textContent).toContain('new.example')
    ;[...sheet.querySelectorAll('button')].find((b) => b.textContent === '保存して送る')!.click()
    await until(() => !!received['wss://new.example'])
    await until(() => [...document.querySelectorAll('dialog[open]')].some((d) => d.textContent?.includes('受け取りました')))

    // 外した old.example にしかなかった投稿も保管され、新しいリレーに届いた
    expect((await readVault(me)).map((e) => e.id)).toContain(onlyOld.id)
    expect(received['wss://new.example']).toContain(onlyOld.id)
    // 読む → リストを保存 → 送る の順
    const firstList = order.indexOf('list 10002')
    expect(order.slice(0, firstList).some((x) => x === 'read wss://old.example')).toBe(true)
    expect(state.lists.get(10002)!.tags.map((t) => t[1])).toEqual(['wss://keep.example', 'wss://new.example'])
  })
})
