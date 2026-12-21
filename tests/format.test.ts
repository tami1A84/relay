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
