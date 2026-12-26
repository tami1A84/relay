// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Event, EventTemplate } from 'nostr-tools'

vi.mock('../src/lib/relays', async (orig) => {
  const real = await orig<typeof import('../src/lib/relays')>()
  return {
    ...real,
    queryEach: vi.fn(async () => new Map()),
    queryEachPaged: vi.fn(async () => ({ found: new Map(), complete: true, stopped: [] })),
    fetchReplaceables: vi.fn(async () => new Map()),
    publish: vi.fn(async (relays: string[]) => relays),
  }
})
vi.mock('../src/lib/keys', async (orig) => {
  const real = await orig<typeof import('../src/lib/keys')>()
  return { ...real, sign: vi.fn(async (t: EventTemplate) => ({ ...t, id: 'd'.repeat(64), pubkey: me, sig: '' })) }
})

import { deletionTemplate } from '../src/lib/lists'
import { publish } from '../src/lib/relays'
import { eventGroups, eventsOf, notes, photos, requestDeletion, state } from '../src/lib/store'
import { eventsScreen, listFor, resetShown } from '../src/ui/events'
import { archive } from '../src/lib/archive'
import { eventPreview, kindName } from '../src/lib/format'

const me = 'a'.repeat(64)
let seq = 0
const ev = (kind: number, created_at: number, content = '', tags: string[][] = []): Event => ({
  id: (++seq).toString(16).padStart(64, '0'),
  pubkey: me,
  kind,
  created_at,
  content,
  tags,
  sig: '',
})

beforeEach(() => {
  resetShown()
  state.me = me
  state.events = new Map()
  state.archived = new Map()
  state.deleted = new Set()
  state.blossomServers = ['https://blossom.example']
  state.lists.set(10002, ev(10002, 1, '', [['r', 'wss://yabu.me']]))
  state.lists.set(10007, null)
  state.eventsLoaded = true
  state.eventsDone = true
  archive.loaded = true
  archive.collectedAt = 1
  archive.pubkey = me
})

describe('一覧は、リレーから読んだものと保管したものの全件', () => {
  it('同じイベントは1つにまとめ、見つかったリレーを合わせる。種類ごとに分ける', () => {
    const note = ev(1, 10, 'こんにちは')
    const old = ev(1, 5, 'ずっと前の投稿')
    const pic = ev(1, 8, `写真 https://blossom.example/${'e'.repeat(64)}.jpg`)
    const like = ev(7, 9, '+')
    const long = ev(30023, 7, '本文', [['d', 'a'], ['title', '長い話']])
    const mute = ev(10000, 6, 'secret')
    state.events.set(note.id, { event: note, relays: ['wss://yabu.me'] })
    for (const e of [note, old, pic, like, long, mute]) state.archived.set(e.id, { event: e, relays: ['wss://r.kojira.io'] })
    expect(notes().map((f) => f.event.id)).toEqual([note.id, pic.id, old.id])
    expect(notes()[0]!.relays.sort()).toEqual(['wss://r.kojira.io', 'wss://yabu.me'])
    expect(photos().map((f) => f.event.id)).toEqual([pic.id])
    expect(eventsOf('reactions').map((f) => f.event.id)).toEqual([like.id])
    expect(eventsOf('other').map((f) => f.event.id)).toEqual([long.id])
    expect(eventsOf('lists').map((f) => f.event.id)).toEqual([mute.id])
    expect(eventGroups().get('notes')!.length).toBe(2)
  })

  it('保管しただけのイベントにも削除を依頼でき、見つかったリレーに送る。長文には a も付ける', async () => {
    const long = ev(30023, 7, '本文', [['d', 'essay'], ['title', '長い話']])
    state.archived.set(long.id, { event: long, relays: ['wss://r.kojira.io'] })
    const n = await requestDeletion([long.id])
    expect(n).toBeGreaterThan(0)
    const [targets, sent] = vi.mocked(publish).mock.calls.at(-1)!
    expect(targets).toContain('wss://r.kojira.io')
    expect(sent.tags).toContainEqual(['e', long.id])
    expect(sent.tags).toContainEqual(['a', `30023:${me}:essay`])
    expect(sent.tags).toContainEqual(['k', '30023'])
    expect(state.deleted.has(long.id)).toBe(true)
  })

  it('アドレス型でなければ a は付けない', () => {
    const t = deletionTemplate(me, [ev(1, 1)])
    expect(t.tags.some((x) => x[0] === 'a')).toBe(false)
  })

  it('種類の名前と本文（暗号化されたものは出さない）', () => {
    expect(kindName(7)).toBe('リアクション')
    expect(kindName(31234)).toBe('種類 31234')
    expect(eventPreview(ev(7, 1, '+'))).toBe('いいね')
    expect(eventPreview(ev(6, 1, JSON.stringify({ content: '元の投稿' })))).toBe('元の投稿')
    expect(eventPreview(ev(4, 1, 'abc?iv=xyz'))).toBe('')
    expect(eventPreview(ev(30023, 1, '本文', [['title', '題']]))).toBe('題')
  })
})

describe('一覧の画面', () => {
  const many = (n: number) => {
    for (let i = 0; i < n; i++) {
      const e = ev(1, 1000 + i, `投稿 ${i}`)
      state.archived.set(e.id, { event: e, relays: [] })
    }
  }
  const rows = (el: HTMLElement) => el.querySelectorAll('.notes li').length

  it('全件を一度に描かず、続きは末尾のボタン（見えたら自動）で足す', () => {
    many(400)
    const el = eventsScreen('notes', () => {})
    expect(el.querySelector('.list-count')!.textContent).toBe('400件')
    expect(rows(el)).toBe(150)
    const tail = el.querySelector<HTMLButtonElement>('.list-tail button')!
    expect(tail.textContent).toBe('続きを表示（残り 250件）')
    tail.click()
    expect(rows(el)).toBe(300)
    el.querySelector<HTMLButtonElement>('.list-tail button')!.click()
    expect(rows(el)).toBe(400)
    expect(el.querySelector('.list-tail button')).toBeNull()
  })

  it('検索は、まだ描いていない行も含めた全件から絞る', () => {
    many(400)
    const el = eventsScreen('notes', () => {})
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!
    input.value = '投稿 3'
    input.dispatchEvent(new Event('input'))
    // 語ごとの AND：「投稿」と「3」を含むもの（0〜399 のうち 3 を含む数）
    expect(listFor('notes').length).toBe(157)
    expect(listFor('notes').length).toBeGreaterThan(150)
    expect(el.textContent).toContain('投稿 3')
    expect(el.textContent).toContain('投稿 300')
    input.value = ''
    input.dispatchEvent(new Event('input'))
  })

  it('選ぶと、一覧を描き直さずに数が変わる。あとから描いた行も選んだまま', () => {
    many(200)
    let rerenders = 0
    const el0 = eventsScreen('notes', () => rerenders++)
    ;[...el0.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '選択')!.click()
    const el = eventsScreen('notes', () => rerenders++)
    rerenders = 0
    const first = el.querySelector<HTMLButtonElement>('.notes li .note-item')!
    first.click()
    expect(rerenders).toBe(0)
    expect(first.classList.contains('chosen')).toBe(true)
    expect(el.querySelector('.select-count')!.textContent).toBe('1件を選択')
    expect(el.querySelector<HTMLButtonElement>('.selectbar .danger')!.textContent).toBe('削除を依頼（1）')
    el.querySelector<HTMLButtonElement>('.list-tail button')!.click()
    expect(el.querySelectorAll('.note-item.chosen').length).toBe(1)
  })

  it('プロフィール・リストと削除の依頼は、見るだけ（選択がない）', () => {
    const mute = ev(10000, 6)
    state.archived.set(mute.id, { event: mute, relays: [] })
    const el = eventsScreen('lists', () => {})
    expect(el.textContent).toContain('ミュート')
    expect([...el.querySelectorAll('.topbar button')].some((b) => b.textContent === '選択')).toBe(false)
  })

  it('まだ集めていなければ「すべて読み込む」を出す', () => {
    archive.collectedAt = null
    many(3)
    const el = eventsScreen('reactions', () => {})
    expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'すべて読み込む')).toBe(true)
  })
})

describe('検索の欄（スクロール中も使える）', () => {
  const many = (n: number) => {
    for (let i = 0; i < n; i++) {
      const e = ev(1, 1000 + i, `投稿 ${i}`)
      state.archived.set(e.id, { event: e, relays: [] })
    }
  }

  it('絞ると一覧の先頭へ。語を消すと、始める前の位置と描いていた行数に戻る', () => {
    many(400)
    const el = eventsScreen('notes', () => {})
    document.body.append(el)
    el.querySelector<HTMLButtonElement>('.list-tail button')!.click() // 300行まで描いた
    const to = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 5000 })
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!
    input.value = '投稿 12'
    input.dispatchEvent(new Event('input'))
    expect(to).toHaveBeenLastCalledWith(0, 0)
    expect(el.textContent).toContain('投稿 12')
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    input.value = ''
    input.dispatchEvent(new Event('input'))
    expect(to).toHaveBeenLastCalledWith(0, 5000)
    expect(el.querySelectorAll('.notes li').length).toBe(300)
    to.mockRestore()
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    el.remove()
  })

  it('検索の欄は一覧の外（main の最初）に置く（CSS で上に張り付く）', () => {
    many(5)
    const el = eventsScreen('notes', () => {})
    const main = el.querySelector('.events-main')!
    expect(main.firstElementChild!.classList.contains('search-form')).toBe(true)
  })
})
