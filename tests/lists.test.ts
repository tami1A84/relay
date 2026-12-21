import { describe, expect, it } from 'vitest'
import { buildListTags, deletionTemplate, parseList, sameEntries, summary } from '../src/lib/lists'

const ev = (kind: number, tags: string[][], created_at = 1) => ({ kind, tags, content: '', created_at })

describe('parseList', () => {
  it('10002 の印を読み、重複をまとめる', () => {
    const e = ev(10002, [
      ['r', 'wss://a.example/'],
      ['r', 'wss://b.example', 'read'],
      ['r', 'wss://c.example', 'write'],
      ['r', 'wss://A.example', 'write'],
      ['r', 'https://bad.example'],
      ['p', 'x'],
    ])
    expect(parseList(10002, e)).toEqual([
      { url: 'wss://a.example', read: true, write: true },
      { url: 'wss://b.example', read: true, write: false },
      { url: 'wss://c.example', read: false, write: true },
    ])
  })

  it('10050 は relay タグを読む', () => {
    const e = ev(10050, [
      ['relay', 'wss://relay.us.whitenoise.chat'],
      ['r', 'wss://ignored.example'],
    ])
    expect(parseList(10050, e).map((x) => x.url)).toEqual(['wss://relay.us.whitenoise.chat'])
  })
})

describe('buildListTags', () => {
  it('知らないタグを残して、リレーだけ差し替える', () => {
    const base = ev(10050, [
      ['relay', 'wss://old.example'],
      ['a', '30002:abc:fav'],
      ['client', 'x'],
    ])
    const tags = buildListTags(10050, [{ url: 'wss://new.example', read: true, write: true }], base)
    expect(tags).toEqual([
      ['relay', 'wss://new.example'],
      ['a', '30002:abc:fav'],
      ['client', 'x'],
    ])
  })

  it('10002 は読み書きの両方なら印を付けない', () => {
    const tags = buildListTags(
      10002,
      [
        { url: 'wss://a.example', read: true, write: true },
        { url: 'wss://b.example', read: true, write: false },
        { url: 'wss://c.example', read: false, write: true },
      ],
      null,
    )
    expect(tags).toEqual([
      ['r', 'wss://a.example'],
      ['r', 'wss://b.example', 'read'],
      ['r', 'wss://c.example', 'write'],
    ])
  })

  it('読み取り → 書き戻しで同じになる', () => {
    const e = ev(10002, [
      ['r', 'wss://a.example'],
      ['r', 'wss://b.example', 'read'],
    ])
    const again = ev(10002, buildListTags(10002, parseList(10002, e), e))
    expect(sameEntries(parseList(10002, again), parseList(10002, e))).toBe(true)
  })
})

describe('summary', () => {
  it('要約', () => {
    expect(summary(10050, [])).toBe('未設定')
    expect(
      summary(10002, [
        { url: 'wss://a', read: true, write: true },
        { url: 'wss://b', read: true, write: false },
      ]),
    ).toBe('読み 2・書き 1')
    expect(summary(10050, [{ url: 'wss://a', read: true, write: true }])).toBe('受信用 1')
  })
})

describe('deletionTemplate', () => {
  const me = 'a'.repeat(64)
  const other = 'b'.repeat(64)
  it('自分のイベントだけを e で指し、kind を k で付ける', () => {
    const t = deletionTemplate(
      me,
      [
        { id: '1'.repeat(64), kind: 1, pubkey: me },
        { id: '2'.repeat(64), kind: 20, pubkey: me },
        { id: '3'.repeat(64), kind: 1, pubkey: other },
      ],
      100,
    )
    expect(t).toEqual({
      kind: 5,
      created_at: 100,
      content: '',
      tags: [
        ['e', '1'.repeat(64)],
        ['e', '2'.repeat(64)],
        ['k', '1'],
        ['k', '20'],
      ],
    })
  })
})
