// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { AGGREGATORS, indexers, saveIndexers } from '../src/lib/relays'

describe('インデクサー', () => {
  beforeEach(() => localStorage.clear())

  it('保存がなければ初期値を読む', () => {
    expect(indexers()).toEqual(AGGREGATORS)
  })

  it('この端末に保存した一覧を読み、正しくない URL と重複は落とす', () => {
    saveIndexers(['wss://a.example', 'https://nope.example', 'wss://a.example', 'wss://b.example/'])
    expect(indexers()).toEqual(['wss://a.example', 'wss://b.example'])
  })

  it('壊れた保存は初期値に戻す', () => {
    localStorage.setItem('relay:indexers', '{broken')
    expect(indexers()).toEqual(AGGREGATORS)
  })
})
