// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { PASSKEY_HOSTS, passkeyHostAllowed, rpIdFor } from '../src/lib/keys'

describe('パスキーの場所', () => {
  it('本番は www からもドメインそのものからも rpId を arelay.xyz にそろえる', () => {
    expect(rpIdFor('www.arelay.xyz')).toBe('arelay.xyz')
    expect(rpIdFor('arelay.xyz')).toBe('arelay.xyz')
    expect(rpIdFor('relay-beta-one-20.vercel.app')).toBe('relay-beta-one-20.vercel.app')
    expect(rpIdFor('localhost')).toBe('localhost')
    expect(rpIdFor('evilarelay.xyz')).toBe('evilarelay.xyz')
  })

  it('本番とテストの場所でパスキーを作れる', () => {
    for (const host of ['www.arelay.xyz', 'arelay.xyz', 'relay-beta-one-20.vercel.app', 'localhost'])
      expect(passkeyHostAllowed(host)).toBe(true)
    expect(passkeyHostAllowed('example.com')).toBe(false)
    expect(PASSKEY_HOSTS).not.toContain('')
  })
})
