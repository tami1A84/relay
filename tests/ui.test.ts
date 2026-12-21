// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/lib/relays', async (orig) => {
  const real = await orig<typeof import('../src/lib/relays')>()
  return { ...real, queryEach: vi.fn(async () => new Map()), fetchReplaceables: vi.fn(async () => new Map()) }
})
vi.mock('../src/lib/health', async (orig) => {
  const real = await orig<typeof import('../src/lib/health')>()
  return { ...real, check: vi.fn() }
})

import { editorScreen } from '../src/ui/editor'
import { eventsScreen } from '../src/ui/events'
import { homeScreen } from '../src/ui/home'
import { state } from '../src/lib/store'

const me = 'a'.repeat(64)
const ev = (kind: number, tags: string[][], content = '', created_at = 1700000000) => ({
  id: String(kind).padStart(64, '0'),
  pubkey: me,
  kind,
  tags,
  content,
  created_at,
  sig: '',
})

beforeEach(() => {
  state.me = me
  state.profile = { name: '<b>SHOHEI</b>', picture: 'https://img.example/a.png' }
  state.lists.set(10002, ev(10002, [['r', 'wss://yabu.me'], ['r', 'wss://relay.damus.io', 'read']]))
  state.lists.set(10050, ev(10050, [['relay', 'wss://relay.us.whitenoise.chat'], ['relay', 'wss://relay.eu.whitenoise.chat']]))
  state.lists.set(10007, null)
  const photo = ev(1, [], 'きょう https://img.example/p.jpg', 1700000100)
  photo.id = 'b'.repeat(64)
  const note = ev(1, [], '<script>x</script>こんにちは', 1700000200)
  note.id = 'c'.repeat(64)
  state.events.set(photo.id, { event: photo, relays: ['wss://yabu.me'] })
  state.events.set(note.id, { event: note, relays: ['wss://yabu.me', 'wss://relay.damus.io'] })
  state.deleted = new Set([note.id])
  state.eventsLoaded = true
  state.eventsDone = true
})

describe('画面', () => {
  it('ホームにカードが並び、名前はテキストのまま', () => {
    const el = homeScreen(() => {})
    const titles = [...el.querySelectorAll('.card-title')].map((x) => x.textContent)
    expect(titles).toEqual(['リレー', 'メッセージ', '写真', '投稿', '検索', 'お気に入り', 'ブロック'])
    expect(el.querySelector('.profile-name')!.textContent).toBe('<b>SHOHEI</b>')
    expect(el.querySelector('b')).toBeNull()
    const summaries = [...el.querySelectorAll('.card-summary')].map((x) => x.textContent)
    expect(summaries).toEqual(['読み 2・書き 1', '受信用 2', '1枚', '2件', '未設定', '', ''])
    expect(el.textContent).toContain('relay.us.whitenoise.chat')
  })

  it('編集の画面は変更がなければ保存を押せない', () => {
    const el = editorScreen(10050, () => {})
    const save = [...el.querySelectorAll('button')].find((b) => b.textContent === '保存')!
    expect(save.disabled).toBe(true)
    expect(el.querySelectorAll('.edit-row').length).toBe(2)
  })

  it('投稿の画面は本文をテキストで出し、依頼済みの印を付ける', () => {
    const el = eventsScreen('notes', () => {})
    expect(el.querySelector('script')).toBeNull()
    expect(el.textContent).toContain('<script>x</script>こんにちは')
    expect(el.textContent).toContain('依頼済み')
    expect(el.querySelector('.selectbar')).toBeNull()
  })
})
