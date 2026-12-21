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
import { profileScreen } from '../src/ui/profile'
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
  state.profileEvent = ev(0, [['alt', 'x']], JSON.stringify({ name: 'shohei', about: 'hi', lud16: 'a@b.co', custom: 1 }))
  state.blossomServers = ['https://blossom.example']
  const photo = ev(1, [], `きょう https://blossom.example/${'e'.repeat(64)}.jpg`, 1700000100)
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
    expect(titles).toEqual(['リレー', '写真', '投稿'])
    expect(el.querySelector('a.profile')!.getAttribute('href')).toBe('#/profile')
    const sections = [...el.querySelectorAll('.card-section')].map((x) => x.textContent)
    // リレーのカードは読み・書きの欄だけ（ほかの欄は要約と、リレーの画面で見る）
    expect(sections).toEqual(['読み・書き'])
    expect(el.querySelector('.profile-name')!.textContent).toBe('<b>SHOHEI</b>')
    expect(el.querySelector('b')).toBeNull()
    const summaries = [...el.querySelectorAll('.card-summary')].map((x) => x.textContent)
    expect(summaries).toEqual(['読み 2・書き 1・受信用 2', '1枚', '2件'])
    // 受信用のリレーはカードには出さない（読み・書きの欄だけ）
    expect(el.textContent).toContain('relay.damus.io')
    expect(el.textContent).not.toContain('relay.us.whitenoise.chat')
  })

  it('編集の画面は変更がなければ保存を押せない', () => {
    const el = editorScreen({ kinds: [10002, 10050, 10007], title: 'リレー', indexers: true }, () => {})
    const save = [...el.querySelectorAll('button')].find((b) => b.textContent === '保存')!
    expect(save.disabled).toBe(true)
    const labels = [...el.querySelectorAll('.section-label')].map((x) => x.textContent)
    expect(labels).toEqual(['読み・書き', 'メッセージの受信用', '検索', 'インデクサー'])
    // 2 + 2 + 0 と、インデクサー5（この端末だけ。外せる）
    expect(el.querySelectorAll('.edit-row').length).toBe(9)
    expect(el.querySelectorAll('.edit-row .minus').length).toBe(9)
    expect(el.querySelectorAll('.edit-row.readonly').length).toBe(0)
  })

  it('投稿の画面は本文をテキストで出し、依頼済みの印を付ける', () => {
    const el = eventsScreen('notes', () => {})
    expect(el.querySelector('script')).toBeNull()
    expect(el.textContent).toContain('<script>x</script>こんにちは')
    expect(el.textContent).toContain('依頼済み')
    expect(el.querySelector('.selectbar')).toBeNull()
  })

  it('プロフィールの編集は元の値を入れ、変えるまで保存を押せない', () => {
    const el = profileScreen(() => {})
    const v = (k: string) => (el.querySelector(`[data-key="${k}"]`) as HTMLInputElement).value
    expect(v('name')).toBe('shohei')
    expect(v('about')).toBe('hi')
    expect(v('lud16')).toBe('a@b.co')
    const save = [...el.querySelectorAll('button')].find((b) => b.textContent === '保存')!
    expect(save.disabled).toBe(true)
    const input = el.querySelector('[data-key="display_name"]') as HTMLInputElement
    input.value = 'SHOHEI'
    input.dispatchEvent(new Event('input'))
    expect(save.disabled).toBe(false)
  })

  it('写真の画面は、見つかったリレーと Blossom サーバーを出す', () => {
    const el = eventsScreen('photos', () => {})
    const sources = el.querySelector('.sources')!
    const labels = [...sources.querySelectorAll('.section-label')].map((x) => x.textContent)
    expect(labels).toEqual(['見つかったリレー 1', 'Blossom サーバー 1'])
    const rows = [...sources.querySelectorAll('.source-row')].map((x) => x.textContent)
    expect(rows).toEqual(['yabu.me1枚', 'blossom.example1枚'])
  })

  it('投稿の検索は、打った語で手元の一覧を絞り込む', async () => {
    const el = eventsScreen('notes', () => {})
    document.body.append(el)
    const input = el.querySelector('input[type="search"]') as HTMLInputElement
    expect(input).not.toBeNull()
    input.value = 'こんにちは'
    input.dispatchEvent(new Event('input'))
    const visible = () => [...el.querySelectorAll<HTMLElement>('.notes li')].filter((li) => !li.hidden).length
    expect(visible()).toBe(1)
    input.value = 'ないことば'
    input.dispatchEvent(new Event('input'))
    expect(visible()).toBe(0)
    expect((el.querySelector('.footnote') as HTMLElement).hidden).toBe(false)
    input.value = ''
    input.dispatchEvent(new Event('input'))
    expect(visible()).toBe(2)
    el.remove()
  })
})
