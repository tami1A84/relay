import { describe, expect, it } from 'vitest'
import type { Event } from 'nostr-tools'
import { addedRelays, countByGroup, deletedBy, selectForBackup, selectForBroadcast, toJsonl } from '../src/lib/backup'

const me = 'a'.repeat(64)
const other = 'b'.repeat(64)
let seq = 0
const ev = (kind: number, created_at: number, tags: string[][] = [], pubkey = me): Event => ({
  id: (++seq).toString(16).padStart(64, '0'),
  pubkey,
  kind,
  created_at,
  content: '',
  tags,
  sig: '',
})

describe('保管するイベントを選ぶ', () => {
  it('自分のものだけ、一時的・期限切れを除き、置き換え可能なものは最新だけ', () => {
    const note = ev(1, 10)
    const oldList = ev(10002, 5)
    const newList = ev(10002, 9)
    const article1 = ev(30023, 5, [['d', 'a']])
    const article2 = ev(30023, 8, [['d', 'a']])
    const articleB = ev(30023, 6, [['d', 'b']])
    const ephemeral = ev(20001, 10)
    const expired = ev(1, 10, [['expiration', '100']])
    const notMine = ev(1, 10, [], other)
    const got = selectForBackup([note, oldList, newList, article1, article2, articleB, ephemeral, expired, notMine], me, 1000)
    expect(new Set(got.map((e) => e.id))).toEqual(new Set([note.id, newList.id, article2.id, articleB.id]))
    // 古い順
    expect(got.map((e) => e.created_at)).toEqual([...got.map((e) => e.created_at)].sort((a, b) => a - b))
  })

  it('削除を依頼したもの（e と a）は外し、削除の依頼そのものは残す', () => {
    const gone = ev(1, 10)
    const kept = ev(1, 11)
    const art = ev(30023, 5, [['d', 'x']])
    const del = ev(5, 20, [
      ['e', gone.id],
      ['a', `30023:${me}:x`],
    ])
    const artAfter = ev(30023, 30, [['d', 'x']])
    const got = selectForBackup([gone, kept, art, del, artAfter], me, 1000)
    expect(got.map((e) => e.id)).toEqual([kept.id, del.id, artAfter.id])
    expect(deletedBy([del], me).ids.has(gone.id)).toBe(true)
  })

  it('ほかの人の削除の依頼では外さない', () => {
    const mine = ev(1, 10)
    const del = ev(5, 20, [['e', mine.id]], other)
    expect(selectForBackup([mine, del], me, 1000).map((e) => e.id)).toEqual([mine.id])
  })
})

describe('送るイベントと、新しいリレー', () => {
  it('保護されたイベント（NIP-70）は送らない', () => {
    const a = ev(1, 1)
    const b = ev(1, 2, [['-']])
    expect(selectForBroadcast([b, a]).map((e) => e.id)).toEqual([a.id])
  })

  it('新しく入ったリレーだけ', () => {
    expect(addedRelays(['wss://a', 'wss://b'], ['wss://b', 'wss://c', 'wss://d'])).toEqual(['wss://c', 'wss://d'])
    expect(addedRelays(['wss://a'], ['wss://a'])).toEqual([])
  })

  it('内訳と書き出し', () => {
    const list = [ev(1, 1), ev(20, 2), ev(7, 3), ev(0, 4), ev(5, 5), ev(9734, 6)]
    expect(countByGroup(list)).toEqual({ notes: 1, pictures: 1, reactions: 1, lists: 1, deletions: 1, other: 1 })
    const text = toJsonl(list.slice(0, 2))
    expect(text.trim().split('\n').map((l) => JSON.parse(l).id)).toEqual([list[0]!.id, list[1]!.id])
    expect(toJsonl([])).toBe('')
  })

  it('写真は写真の画面と同じ数え方：kind:20 と、Blossom の画像がある kind:1', () => {
    const sha = 'ab'.repeat(32)
    const photoPost = { ...ev(1, 7), content: `今日 https://blossom.example/${sha}.jpg` }
    const otherImage = { ...ev(1, 8), content: 'https://other.example/a.jpg' }
    const list = [ev(1, 1), ev(20, 2), photoPost, otherImage]
    expect(countByGroup(list, ['https://blossom.example'])).toMatchObject({ notes: 2, pictures: 2 })
    // Blossom のサーバーを公開していなければ、kind:1 は投稿のまま
    expect(countByGroup(list)).toMatchObject({ notes: 3, pictures: 1 })
  })
})
