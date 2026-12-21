import { describe, expect, it } from 'vitest'
import { blobRef, blossomOrigins, blossomUrls, imageUrls, isPhoto, relayUrl, textWithoutImages } from '../src/lib/format'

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

describe('写真（Blossom のサーバーの画像だけ）', () => {
  const HASH = 'b1674191a88ec5cdd733e4240a81803105dc412d6c6708d53ab94fc248f4f553'
  const origins = ['https://blossom.example']

  it('imeta と本文の画像URLを拾う（写真かどうかは別に決める）', () => {
    const e = {
      kind: 1,
      content: 'きょうの空 https://img.example/a.jpg\nhttps://example.com/page',
      tags: [['imeta', 'url https://img.example/b', 'm image/png']],
    }
    expect(imageUrls(e)).toEqual(['https://img.example/b', 'https://img.example/a.jpg'])
    expect(textWithoutImages(e)).toBe('きょうの空 \nhttps://example.com/page')
  })

  it('Blossom の /<sha256> で、許可リストのサーバーの画像だけ写真', () => {
    const ok = { kind: 1, content: `https://blossom.example/${HASH}.jpg`, tags: [] }
    expect(isPhoto(ok, origins)).toBe(true)
    expect(blossomUrls(ok, origins)).toEqual([`https://blossom.example/${HASH}.jpg`])
    // 許可リストにないサーバー、ハッシュでないパス、http は写真にしない
    expect(isPhoto({ kind: 1, content: `https://other.example/${HASH}.jpg`, tags: [] }, origins)).toBe(false)
    expect(isPhoto({ kind: 1, content: 'https://blossom.example/a.jpg', tags: [] }, origins)).toBe(false)
    expect(isPhoto({ kind: 1, content: `http://blossom.example/${HASH}.jpg`, tags: [] }, origins)).toBe(false)
  })

  it('kind:20 も、Blossom の画像がなければ写真にしない', () => {
    expect(isPhoto({ kind: 20, content: '', tags: [['imeta', `url https://blossom.example/${HASH}`, 'm image/jpeg']] }, origins)).toBe(true)
    expect(isPhoto({ kind: 20, content: '', tags: [['imeta', 'url https://img.example/x.jpg', 'm image/jpeg']] }, origins)).toBe(false)
    expect(isPhoto({ kind: 20, content: '', tags: [] }, origins)).toBe(false)
  })

  it('画像のURLから、オリジンと sha256 を取り出す', () => {
    const HASH = 'b1674191a88ec5cdd733e4240a81803105dc412d6c6708d53ab94fc248f4f553'
    expect(blobRef(`https://blossom.example/${HASH.toUpperCase()}.png`)).toEqual({ origin: 'https://blossom.example', sha256: HASH })
    expect(blobRef(`https://blossom.example/${HASH}`)).toEqual({ origin: 'https://blossom.example', sha256: HASH })
    expect(blobRef('https://blossom.example/a/' + HASH + '.jpg')).toBeNull()
    expect(blobRef('https://blossom.example/a.jpg')).toBeNull()
  })

  it('許可リストは kind:10063 の server タグ、https だけ、順番どおり', () => {
    expect(
      blossomOrigins([
        ['server', 'https://b.example/path'],
        ['server', 'http://c.example'],
        ['server', 'https://b.example'],
        ['server', 'nope'],
        ['relay', 'wss://r.example'],
        ['server', 'https://a.example'],
      ]),
    ).toEqual(['https://b.example', 'https://a.example'])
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
