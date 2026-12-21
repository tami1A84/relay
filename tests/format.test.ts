import { describe, expect, it } from 'vitest'
import { imageUrls, isPhoto, relayUrl, textWithoutImages } from '../src/lib/format'

describe('relayUrl', () => {
  it('wss だけを受け付けてそろえる', () => {
    expect(relayUrl('wss://Relay.Example.com/')).toBe('wss://relay.example.com')
    expect(relayUrl('relay.example.com')).toBe('wss://relay.example.com')
    expect(relayUrl('wss://relay.example.com/inbox/')).toBe('wss://relay.example.com/inbox')
    expect(relayUrl('ws://localhost:7777')).toBe('ws://localhost:7777')
    expect(relayUrl('ws://relay.example.com')).toBeNull()
    expect(relayUrl('https://relay.example.com')).toBeNull()
    expect(relayUrl('wss://nodot')).toBeNull()
    expect(relayUrl('')).toBeNull()
  })
})

describe('写真', () => {
  it('imeta と本文の画像URLを拾う', () => {
    const e = {
      kind: 1,
      content: 'きょうの空 https://img.example/a.jpg\nhttps://example.com/page',
      tags: [['imeta', 'url https://img.example/b', 'm image/png']],
    }
    expect(imageUrls(e)).toEqual(['https://img.example/b', 'https://img.example/a.jpg'])
    expect(isPhoto(e)).toBe(true)
    expect(textWithoutImages(e)).toBe('きょうの空 \nhttps://example.com/page')
  })

  it('http の画像は拾わない', () => {
    expect(isPhoto({ kind: 1, content: 'http://img.example/a.jpg', tags: [] })).toBe(false)
  })

  it('kind:20 は写真', () => {
    expect(isPhoto({ kind: 20, content: '', tags: [] })).toBe(true)
  })
})

import { mergeProfile, profileFieldError, profileFields } from '../src/lib/format'

describe('プロフィール', () => {
  it('知らない項目を残し、空にした項目を消し、displayName をそろえる', () => {
    const base = JSON.stringify({ name: 'a', displayName: 'A', display_name: 'A', about: 'x', custom: { k: 1 } })
    const out = JSON.parse(mergeProfile(base, { display_name: ' B ', about: '' }))
    expect(out).toEqual({ name: 'a', displayName: 'B', display_name: 'B', custom: { k: 1 } })
  })

  it('渡さなかった項目には触れない', () => {
    const base = JSON.stringify({ name: 'a', picture: 'https://p.example/a.png' })
    expect(JSON.parse(mergeProfile(base, { name: 'b' }))).toEqual({ name: 'b', picture: 'https://p.example/a.png' })
  })

  it('壊れた content は空として扱う', () => {
    expect(profileFields('{').name).toBe('')
    expect(JSON.parse(mergeProfile('[1]', { name: 'x' }))).toEqual({ name: 'x' })
  })

  it('URLは https だけ、アドレスは形を確かめる', () => {
    expect(profileFieldError('picture', 'http://a.example/x.png')).not.toBeNull()
    expect(profileFieldError('picture', 'https://a.example/x.png')).toBeNull()
    expect(profileFieldError('lud16', 'nope')).not.toBeNull()
    expect(profileFieldError('nip05', 'example.com')).toBeNull()
    expect(profileFieldError('nip05', 'me@example.com')).toBeNull()
    expect(profileFieldError('name', '')).toBeNull()
  })
})

import { matchesQuery } from '../src/lib/format'

describe('投稿の検索', () => {
  it('空白で区切った語がすべて含まれるか、全角半角と大文字小文字をそろえて見る', () => {
    expect(matchesQuery('今日はNostrのリレーを整理した', 'nostr リレー')).toBe(true)
    expect(matchesQuery('今日はＮＯＳＴＲのリレー', 'nostr')).toBe(true)
    expect(matchesQuery('今日はNostr', 'nostr 写真')).toBe(false)
    expect(matchesQuery('なんでも', '  ')).toBe(true)
  })
})
