// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Event, Filter } from 'nostr-tools'

const me = 'a'.repeat(64)
const BLOSSOM = 'https://blossom.example'
const ev = (kind: number, created_at: number, tags: string[][] = [], content = ''): Event => ({
  id: `${kind.toString(16).padStart(4, '0')}${created_at.toString(16).padStart(60, '0')}`,
  pubkey: me,
  kind,
  created_at,
  content,
  tags,
  sig: '',
})
const nip65 = ev(10002, 10, [
  ['r', 'wss://yabu.me'],
  ['r', 'wss://nos.lol', 'write'],
  ['r', 'wss://relay.damus.io', 'read'],
])
const servers = ev(10063, 10, [['server', BLOSSOM]])

const img = (n: number) => `${BLOSSOM}/${n.toString(16).padStart(64, '0')}.jpg`

// 新しい順に：文字だけの投稿 1200 件、その前に kind:20 の写真 40 件と、写真入りの kind:1 が 30 件
const texts = Array.from({ length: 1200 }, (_, i) => ev(1, 100000 - i, [], `ひとこと ${i}`))
const pictures = Array.from({ length: 40 }, (_, i) => ev(20, 50000 - i, [['imeta', `url ${img(i)}`, 'm image/jpeg']]))
const photoNotes = Array.from({ length: 30 }, (_, i) => ev(1, 40000 - i, [], `写真 ${img(1000 + i)}`))
const all = [...texts, ...pictures, ...photoNotes]

/** リレーごとの1回の上限（NIP-11 の max_limit にあたる）。damus は100件しか返さないことにする。 */
const maxLimit: Record<string, number> = { 'wss://relay.damus.io': 100 }
/** yabu.me にだけ全部、nos.lol には写真だけ、ほかは空。 */
const holds = (url: string, e: Event) =>
  url === 'wss://yabu.me' || url === 'wss://relay.damus.io' || (url === 'wss://nos.lol' && e.kind === 20)

vi.mock('../src/lib/relays', async (orig) => {
  const real = await orig<typeof import('../src/lib/relays')>()
  return {
    ...real,
    fetchReplaceables: vi.fn(async () => new Map([[10002, nip65], [10063, servers]])),
  }
})

import { loadEvents, photos, start, state } from '../src/lib/store'
import { AGGREGATORS, pool } from '../src/lib/relays'

const asked: { url: string; filter: Filter }[] = []

beforeEach(() => {
  asked.length = 0
  localStorage.clear()
  vi.spyOn(pool, 'querySync').mockImplementation(async (relays: string[], filter: Filter) => {
    const url = relays[0]!
    asked.push({ url, filter })
    const limit = Math.min(filter.limit ?? 500, maxLimit[url] ?? 500)
    return all
      .filter(
        (e) =>
          holds(url, e) &&
          (!filter.kinds || filter.kinds.includes(e.kind)) &&
          (!filter.authors || filter.authors.includes(e.pubkey)) &&
          (filter.until === undefined || e.created_at <= filter.until),
      )
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, limit)
  })
})

describe('写真と投稿の読み込み', () => {
  it('10002 を読んでから、その読み書きのリレーすべてとインデクサーで探す', async () => {
    start(me)
    await loadEvents()
    const urls = new Set(asked.map((a) => a.url))
    for (const r of ['wss://yabu.me', 'wss://nos.lol', 'wss://relay.damus.io', ...AGGREGATORS]) expect(urls).toContain(r)
  })

  it('文字だけの投稿がたくさん新しくても、写真をすべて読む（kind:20 と写真入りの kind:1）', async () => {
    start(me)
    await loadEvents()
    expect(photos().length).toBe(70)
    // 同じ写真が2つのリレーにある
    const pic = state.events.get(pictures[0]!.id)!
    expect(new Set(pic.relays)).toEqual(new Set(['wss://yabu.me', 'wss://relay.damus.io', 'wss://nos.lol']))
  })

  it('1回に100件しか返さないリレーでも、ページを重ねて古いものまで読む', async () => {
    start(me)
    await loadEvents()
    const damusPages = asked.filter((a) => a.url === 'wss://relay.damus.io' && a.filter.kinds?.[0] === 20).length
    expect(damusPages).toBeGreaterThan(1)
    const pic = state.events.get(pictures.at(-1)!.id)!
    expect(pic.relays).toContain('wss://relay.damus.io')
  })
})
