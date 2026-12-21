// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const queried: string[][] = []
const me = 'a'.repeat(64)
const nip65 = {
  id: '1'.repeat(64),
  pubkey: me,
  kind: 10002,
  created_at: 10,
  content: '',
  sig: '',
  tags: [
    ['r', 'wss://yabu.me'],
    ['r', 'wss://nos.lol', 'write'],
    ['r', 'wss://relay.damus.io', 'read'],
  ],
}
const note = (id: string) => ({ id, pubkey: me, kind: 1, created_at: 5, content: 'x', tags: [], sig: '' })

vi.mock('../src/lib/relays', async (orig) => {
  const real = await orig<typeof import('../src/lib/relays')>()
  return {
    ...real,
    fetchReplaceables: vi.fn(async () => new Map([[10002, nip65]])),
    queryEach: vi.fn(async (relays: string[], filter: { kinds: number[] }) => {
      queried.push(relays)
      const out = new Map()
      if (filter.kinds.includes(1)) {
        // 同じ投稿が2つのリレーにある
        const n = note('2'.repeat(64))
        out.set(n.id, { event: n, relays: relays.filter((r) => r === 'wss://yabu.me' || r === 'wss://nos.lol') })
      }
      return out
    }),
  }
})

import { loadEvents, start, state } from '../src/lib/store'
import { AGGREGATORS } from '../src/lib/relays'

beforeEach(() => {
  queried.length = 0
  localStorage.clear()
})

describe('写真と投稿を探すリレー', () => {
  it('初めての起動でも、10002 を読んでから、その読み書きのリレーすべてで探す', async () => {
    start(me)
    expect(state.lists.has(10002)).toBe(false)
    await loadEvents()
    const asked = queried[0]!
    for (const r of ['wss://yabu.me', 'wss://nos.lol', 'wss://relay.damus.io', ...AGGREGATORS]) expect(asked).toContain(r)
    const found = [...state.events.values()][0]!
    expect(found.relays).toEqual(['wss://yabu.me', 'wss://nos.lol'])
  })
})
