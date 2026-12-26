// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Event, Filter } from 'nostr-tools'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'

const sk = generateSecretKey()
const me = getPublicKey(sk)
const signed = (kind: number, created_at: number, tags: string[][] = [], content = '') =>
  finalizeEvent({ kind, created_at, tags, content }, sk) as Event

const nip65 = signed(10002, 100, [
  ['r', 'wss://old.example'],
  ['r', 'wss://keep.example'],
])
// old.example にだけある投稿（リストから外す前に読まないと失われる）と、両方にある投稿、消した投稿と削除の依頼
const onlyOld = signed(1, 10, [], 'old だけ')
const both = signed(1, 20, [], '両方')
const gone = signed(1, 30, [], '消した')
const del = signed(5, 40, [['e', gone.id]])
const prot = signed(1, 50, [['-']], '保護')
const relayData: Record<string, Event[]> = {
  'wss://old.example': [onlyOld, both, gone, del, prot, nip65],
  'wss://keep.example': [both, nip65],
}
/** 1回に返す上限（NIP-11 の max_limit）が小さいリレー */
const relayLimit: Record<string, number> = {}
let manySeq = 0
const many = (n: number): Event[] =>
  Array.from({ length: n }, (_, i) => ({
    id: 'f' + (++manySeq).toString(16).padStart(63, '0'),
    pubkey: me,
    kind: 1,
    created_at: 1000 + i,
    content: `${i}`,
    tags: [],
    sig: '0'.repeat(128),
  }))

vi.mock('../src/lib/relays', async (orig) => {
  const real = await orig<typeof import('../src/lib/relays')>()
  return { ...real, fetchReplaceables: vi.fn(async () => new Map([[10002, nip65]])), indexers: () => [] }
})

import { archive, collect, loadArchive, resetArchive, resultText, sendTo } from '../src/lib/archive'
import { pool, reasonKey } from '../src/lib/relays'
import { notes, refreshLists, start, state } from '../src/lib/store'
import { clearVault, readVault } from '../src/lib/vault'

/** 送り先のリレーの役：受け取ったイベントと、返す OK。 */
const received: Record<string, string[]> = {}
let behave: (url: string, e: Event, attempt: number) => string | null = () => null

beforeEach(async () => {
  await clearVault(me)
  resetArchive()
  localStorage.clear()
  for (const k of Object.keys(received)) delete received[k]
  behave = () => null
  vi.spyOn(pool, 'querySync').mockImplementation(async (relays: string[], f: Filter) => {
    const url = relays[0]!
    return (relayData[url] ?? [])
      .filter((e) => (!f.authors || f.authors.includes(e.pubkey)) && (f.until === undefined || e.created_at <= f.until))
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, Math.min(f.limit ?? 500, relayLimit[url] ?? Infinity))
  })
  const attempts = new Map<string, number>()
  vi.spyOn(pool, 'ensureRelay').mockImplementation(async (url: string) => {
    if (url === 'wss://down.example') throw new Error('connection failed')
    return {
      publish: async (e: Event) => {
        const k = `${url} ${e.id}`
        const n = attempts.get(k) ?? 0
        attempts.set(k, n + 1)
        const err = behave(url, e, n)
        if (err) throw new Error(err)
        ;(received[url] ??= []).push(e.id)
        return ''
      },
    } as never
  })
  start(me)
  await refreshLists()
})

describe('自分のイベントを集めて保管する', () => {
  it('いまのリレーから集めて、端末（IndexedDB）に保管する。消したものは外し、削除の依頼は残す', async () => {
    const r = await collect()
    const ids = new Set((await readVault(me)).map((e) => e.id))
    expect(ids).toEqual(new Set([onlyOld.id, both.id, del.id, prot.id, nip65.id]))
    expect(r.total).toBe(5)
    expect(new Set(r.answered)).toEqual(new Set(['wss://old.example', 'wss://keep.example']))
    // もう一度集めても増えない
    expect((await collect()).added).toBe(0)
  })
})

describe('保管したものを一覧に出す', () => {
  it('集めたものは、見つかったリレーと一緒に保管され、開き直しても一覧に出る', async () => {
    await collect()
    resetArchive()
    expect(state.archived.size).toBe(0)
    await loadArchive()
    expect(state.archived.get(onlyOld.id)?.relays).toEqual(['wss://old.example'])
    expect(state.archived.get(both.id)?.relays.sort()).toEqual(['wss://keep.example', 'wss://old.example'])
    expect(notes().some((f) => f.event.id === onlyOld.id)).toBe(true)
  })
})

describe('古いものまで集める', () => {
  it('1回に5件しか返さないリレーでも、20ページで止めずに最後まで集める', async () => {
    relayData['wss://small.example'] = many(600)
    relayLimit['wss://small.example'] = 5
    await collect(['wss://small.example'])
    expect(archive.events.length).toBe(600)
    expect(archive.stopped).toEqual([])
  })

  it('上限まで読んでも終わらなかったリレーと、見つからなかったリレーを覚えておく', async () => {
    relayData['wss://huge.example'] = many(300)
    relayLimit['wss://huge.example'] = 2
    relayData['wss://empty.example'] = []
    await collect(['wss://huge.example', 'wss://empty.example'])
    expect(archive.stopped).toEqual(['wss://huge.example'])
    expect(archive.answered).toEqual(['wss://huge.example'])
    expect(archive.asked).toEqual(['wss://huge.example', 'wss://empty.example'])
    // 1ページ目は2件、その先は重なる1件を除いて1件ずつ。200ページで止まる
    expect(archive.events.length).toBe(201)
  })
})

describe('新しいリレーへ送る', () => {
  it('署名はそのまま送り、保護されたイベントは送らない', async () => {
    await collect()
    const [res] = await sendTo(['wss://new.example'])
    expect(res!.ok).toBe(4)
    expect(new Set(received['wss://new.example'])).toEqual(new Set([onlyOld.id, both.id, del.id, nip65.id]))
    expect(received['wss://new.example']).not.toContain(prot.id)
    expect(resultText(res!)).toBe('4件を受け取りました。')
  })

  it('すでに持っている（duplicate）は受け取ったに数え、rate-limited は待って送り直し、断られたものは理由ごとに数える', async () => {
    await collect()
    behave = (_url, e, attempt) => {
      if (e.id === both.id) return 'duplicate: already have it'
      if (e.id === onlyOld.id && attempt === 0) return 'rate-limited: slow down'
      if (e.id === del.id) return 'blocked: not allowed'
      return null
    }
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const p = sendTo(['wss://new.example'])
    await vi.runAllTimersAsync()
    const [res] = await p
    vi.useRealTimers()
    expect(res!.ok).toBe(3)
    expect(res!.failed).toBe(1)
    expect(res!.reasons).toEqual({ blocked: 1 })
    expect(resultText(res!)).toBe('3件を受け取りました。1件は受け取られませんでした（blocked 1）。')
  })

  it('つながらないリレーは、そう出す', async () => {
    await collect()
    const [res] = await sendTo(['wss://down.example'])
    expect(res!.unreachable).toBe(true)
    expect(resultText(res!)).toBe('つながりませんでした。')
  })

  it('同じ理由で続けて断られたら、残りは送らない', async () => {
    const many = Array.from({ length: 40 }, (_, i) => signed(1, 1000 + i, [], `n${i}`))
    relayData['wss://old.example'] = [...relayData['wss://old.example']!, ...many]
    await collect()
    behave = () => 'auth-required: please auth'
    const [res] = await sendTo(['wss://picky.example'])
    expect(res!.ok).toBe(0)
    expect(res!.failed).toBe(archive.events.length - 1) // 保護された1件は送らない
    expect(res!.reasons['auth-required']).toBe(res!.failed)
  })

  it('理由の先頭の語', () => {
    expect(reasonKey('rate-limited: x')).toBe('rate-limited')
    expect(reasonKey('publish timed out')).toBe('timeout')
    expect(reasonKey('weird')).toBe('error')
  })
})
