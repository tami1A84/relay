// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PASSKEY_HOSTS, passkeyHostAllowed, passkeysUsable, rpIdFor } from '../src/lib/keys'

describe('パスキーの場所', () => {
  it('本番は www からもドメインそのものからも rpId を arelay.xyz にそろえる', () => {
    expect(rpIdFor('www.arelay.xyz')).toBe('arelay.xyz')
    expect(rpIdFor('arelay.xyz')).toBe('arelay.xyz')
    expect(rpIdFor('relay-beta-one-20.vercel.app')).toBe('relay-beta-one-20.vercel.app')
    expect(rpIdFor('localhost')).toBe('localhost')
    expect(rpIdFor('evilarelay.xyz')).toBe('evilarelay.xyz')
  })

  it('relay.atwig.xyz だけ、4つのアプリで共通の atwig.xyz を使い、パスキーを作れる', () => {
    expect(rpIdFor('relay.atwig.xyz')).toBe('atwig.xyz')
    expect(rpIdFor('contact.atwig.xyz')).toBe('contact.atwig.xyz')
    expect(passkeyHostAllowed('relay.atwig.xyz')).toBe(true)
    expect(passkeyHostAllowed('contact.atwig.xyz')).toBe(false)
    expect(passkeyHostAllowed('www.atwig.xyz')).toBe(false)
  })

  it('本番とテストの場所でパスキーを作れる', () => {
    for (const host of ['www.arelay.xyz', 'arelay.xyz', 'relay-beta-one-20.vercel.app', 'localhost'])
      expect(passkeyHostAllowed(host)).toBe(true)
    expect(passkeyHostAllowed('example.com')).toBe(false)
    expect(PASSKEY_HOSTS).not.toContain('')
  })
})

describe('パスキーが使えるかの確認', () => {
  const withCaps = async (caps: Record<string, boolean> | null) => {
    vi.stubGlobal('location', { protocol: 'https:', hostname: 'relay.atwig.xyz' })
    vi.stubGlobal('PublicKeyCredential', caps ? { getClientCapabilities: async () => caps } : {})
    try {
      return await passkeysUsable()
    } finally {
      vi.unstubAllGlobals()
    }
  }

  it('指紋や顔認証のないPC（Linux の Chromium など）でも使える', async () => {
    expect(await withCaps({ 'extension:prf': true, userVerifyingPlatformAuthenticator: false, hybridTransport: true })).toBe(true)
  })
  it('一覧に PRF がないとき、一覧が取れないときも、止めない', async () => {
    expect(await withCaps({ userVerifyingPlatformAuthenticator: false })).toBe(true)
    expect(await withCaps(null)).toBe(true)
  })
  it('PRF が使えないと分かるときだけ止める', async () => {
    expect(await withCaps({ 'extension:prf': false, userVerifyingPlatformAuthenticator: true })).toBe(false)
  })
})

describe('前に拡張機能で入った人（2026-12-26 まで）', () => {
  afterEach(() => localStorage.clear())
  const pubkey = 'a'.repeat(64)

  it('いまの置き場所へ移して、サインアウトするまで入ったまま。鍵のバックアップは出さない', async () => {
    localStorage.setItem('relay:signer', JSON.stringify({ method: 'nip07', pubkey }))
    vi.resetModules()
    const app = await import('../src/lib/keys')
    expect(app.currentPubkey()).toBe(pubkey)
    expect(app.backupCurrent()).toBeNull()
    expect(localStorage.getItem('relay:signer')).toBeNull()
    // 拡張機能がなくなっていたら、ほかの鍵で署名せずに止める
    await expect(app.sign({ kind: 1, content: '', tags: [], created_at: 0 })).rejects.toMatchObject({ name: 'AbortError' })
    app.signOut()
    expect(app.currentPubkey()).toBeNull()
  })
})
