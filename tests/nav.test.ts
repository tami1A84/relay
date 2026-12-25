import { describe, expect, it, vi } from 'vitest'
import { goHome, noteRoute, scrollFor, type NavState } from '../src/lib/nav'

const fakeWin = (length: number) => {
  const back = vi.fn()
  const replace = vi.fn()
  return { win: { history: { length, back }, location: { replace } } as unknown as Window, back, replace }
}
const fresh = (): NavState => ({ fromHome: false, homeScroll: null })

describe('ホームとほかの画面の行き来', () => {
  for (const screen of ['photos', 'notes', 'relays', 'profile', 'list'])
    it(`ホームから開いた画面（${screen}）の戻るは、履歴を1つ戻る`, () => {
      const s = fresh()
      noteRoute('home', screen, 640, false, s)
      const { win, back, replace } = fakeWin(3)
      goHome(win, s)
      expect(back).toHaveBeenCalledOnce()
      expect(replace).not.toHaveBeenCalled()
    })

  it('リンクやホーム画面から直接開いた画面の戻るは、ホームに置き換える（履歴を積まず、行き来がループしない）', () => {
    const s = fresh()
    noteRoute(null, 'photos', 0, true, s)
    const { win, back, replace } = fakeWin(2)
    goHome(win, s)
    expect(back).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith('#/')
  })

  it('ホームに戻ったあと、別のタブの履歴で同じ画面を開き直しても、戻るは履歴を戻る', () => {
    const s = fresh()
    noteRoute('home', 'notes', 100, false, s)
    noteRoute('notes', 'home', 0, false, s)
    noteRoute('home', 'notes', 300, false, s)
    const { win, back } = fakeWin(4)
    goHome(win, s)
    expect(back).toHaveBeenCalledOnce()
  })

  it('ホームに戻ったら、離れたときのスクロール位置に戻す。ほかの画面は先頭から', () => {
    const s = fresh()
    noteRoute('home', 'photos', 640, false, s)
    expect(scrollFor('home', 'photos', s)).toBe(0)
    noteRoute('photos', 'home', 1200, false, s)
    expect(s.fromHome).toBe(false)
    expect(scrollFor('photos', 'home', s)).toBe(640)
    // 一度使ったら忘れる
    expect(scrollFor('photos', 'home', s)).toBe(0)
  })

  it('起動して最初のホームは先頭から', () => {
    const s = fresh()
    noteRoute(null, 'home', 0, true, s)
    expect(scrollFor(null, 'home', s)).toBe(0)
  })
})
