// 鍵はパスキーが守る（flow.signin）。方式は「メッセージ」「連絡先」「ポスト」と同じ Nosskey。
// 秘密鍵をアプリのコードへ取り出さない。署名は NosskeyManager（または NIP-07 の拡張機能）に任せる。

import { NosskeyManager, type NostrKeyInfo } from 'nosskey-sdk'
import type { Event, EventTemplate } from 'nostr-tools'
import { verifyEvent } from 'nostr-tools/pure'

/** 本番のドメイン（オーナーの決定、2026-12-21）。www とドメインそのもので同じパスキーを使う。 */
export const PRODUCTION_DOMAIN = 'arelay.xyz'

/**
 * パスキーを作ってよい場所。relay-beta-one-20.vercel.app は実機テストの場所（オーナーの指定、2026-12-21）。
 * ビルドの環境変数 VITE_PASSKEY_HOSTS（カンマ区切り）でも足せる。
 * ドメインが変わるとパスキーは引き継げない。
 */
/**
 * atwig.xyz への引っ越し（オーナーの決定、2026-12-21。連絡先 issue #20）。
 * 4つのアプリ（連絡先・メッセージ・ポスト・リレー）を atwig.xyz のサブドメインにまとめ、パスキーを atwig.xyz の1つにする。
 * relay.atwig.xyz で動くときだけ rpId を atwig.xyz にする。今のドメインでの動きは変えない。
 */
export const FAMILY_RP_ID = 'atwig.xyz'
export const FAMILY_HOST = 'relay.atwig.xyz'

export const PASSKEY_HOSTS = [
  'localhost',
  FAMILY_HOST,
  PRODUCTION_DOMAIN,
  `www.${PRODUCTION_DOMAIN}`,
  'relay-beta-one-20.vercel.app',
  ...String(import.meta.env.VITE_PASSKEY_HOSTS ?? '')
    .split(',')
    .map((s: string) => s.trim().toLowerCase())
    .filter(Boolean),
]

/**
 * パスキーの rpId。本番は www でもドメインそのものでも arelay.xyz にそろえ、どちらから開いても同じパスキーを使う。
 * それ以外はホスト名のまま。
 */
export function rpIdFor(host: string): string {
  const h = host.toLowerCase()
  if (h === FAMILY_HOST) return FAMILY_RP_ID
  return h === PRODUCTION_DOMAIN || h.endsWith(`.${PRODUCTION_DOMAIN}`) ? PRODUCTION_DOMAIN : h
}

export function passkeyHostAllowed(host = location.hostname): boolean {
  return PASSKEY_HOSTS.includes(host)
}

export const keys = new NosskeyManager({
  cacheOptions: { enabled: true, timeoutMs: 60 * 1000 },
  storageOptions: { enabled: true },
  prfOptions: {
    rpId: rpIdFor(location.hostname),
    userVerification: 'required',
    residentKey: 'required',
    requireResidentKey: true,
  },
})

/**
 * 起動時の確認は getClientCapabilities()。isPrfSupported() は使わない。
 * extension:prf が false と返ったときだけ「使えない」。返さない・取れないときは使える扱い（foundation.family）。
 * 指紋や顔認証のないPC（Linux など）は userVerifyingPlatformAuthenticator が false になる。スマートフォンやセキュリティキーのパスキーは使えるので、見ない。
 * http と IP アドレスの場所では使えない。
 */
export async function passkeysUsable(): Promise<boolean> {
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return false
  if (/^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)) return false
  const PKC = (globalThis as { PublicKeyCredential?: { getClientCapabilities?: () => Promise<Record<string, boolean>> } })
    .PublicKeyCredential
  if (!PKC) return false
  if (!PKC.getClientCapabilities) return true
  try {
    const caps = await PKC.getClientCapabilities()
    return caps['extension:prf'] !== false
  } catch {
    return true
  }
}

// ── NIP-07（拡張機能） ──
// 新しくは入れない（オーナーの依頼、2026-12-26。サインインの方法は9つのアプリで同じにする）。
// 前に拡張機能で入った人が締め出されないように、その人がサインアウトするまでの署名だけを残す。

interface Nip07 {
  getPublicKey(): Promise<string>
  signEvent(e: EventTemplate): Promise<Event>
}

const METHOD_KEY = 'relay:signer'

function nip07(): Nip07 | null {
  const n = (globalThis as { nostr?: Nip07 }).nostr
  return n && typeof n.getPublicKey === 'function' && typeof n.signEvent === 'function' ? n : null
}

/** いまの鍵の公開鍵。パスキーか拡張機能。 */
export function currentPubkey(): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(METHOD_KEY) ?? 'null') as { method: string; pubkey: string } | null
    if (saved?.method === 'nip07' && /^[0-9a-f]{64}$/.test(saved.pubkey)) return saved.pubkey
  } catch {
    /* 壊れた値は無視 */
  }
  return keys.getCurrentKeyInfo()?.pubkey ?? null
}

function usingExtension(): boolean {
  return localStorage.getItem(METHOD_KEY)?.includes('"nip07"') ?? false
}

/** 署名（Face IDで確認、または拡張機能）。作者が自分の鍵と違えば受け取らない。 */
export async function sign(template: EventTemplate): Promise<Event> {
  const me = currentPubkey()
  if (!me) throw new Error('no key')
  let signed: Event
  if (usingExtension()) {
    const n = nip07()
    if (!n) throw new Error('no extension')
    signed = await n.signEvent(template)
  } else {
    signed = (await keys.signEvent({ ...template, pubkey: me })) as Event
  }
  if (signed.pubkey !== me || !verifyEvent(signed)) throw new Error('bad signature')
  return signed
}

/** 「パスキーで始める」：新しいパスキーと、その PRF から直接作る Nostr の鍵。 */
export async function startWithNewPasskey(): Promise<string> {
  const credentialId = await keys.createPasskey({
    rp: { name: 'リレー', id: rpIdFor(location.hostname) },
    user: { name: 'リレー', displayName: 'リレー' },
  })
  const info = await keys.createNostrKey(credentialId)
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

export type LoginResult =
  | { status: 'restored'; pubkey: string }
  | { status: 'ambiguous'; candidates: NostrKeyInfo[] }
  | { status: 'unknown'; credentialId: string }

/** すでにあるパスキーでサインインする。保存済みの鍵の情報が無ければ unknown を返す。 */
export async function loginWithExistingPasskey(): Promise<LoginResult> {
  const r = await keys.loginWithPasskey()
  if (r.status === 'restored') {
    keys.setCurrentKeyInfo(r.keyInfo)
    return { status: 'restored', pubkey: r.keyInfo.pubkey }
  }
  if (r.status === 'ambiguous') return { status: 'ambiguous', candidates: r.candidates }
  return { status: 'unknown', credentialId: r.credentialId }
}

/**
 * バックアップのファイルの鍵で入る（連絡先などで取り込んだ鍵を、同じパスキーで使うとき。メッセージ・ポストと同じ）。
 * 入る前に、そのパスキーでこの鍵を開けることを確かめる（その場で署名するだけで、どこにも送らない）。
 * 同じパスキーにつながった別の鍵（「このパスキーの鍵で始める」で作ったもの）は、この端末の一覧から外す。
 * 外さないと、次の「パスキーでサインイン」でその別の鍵に自動で入ってしまうため。
 */
export async function signInWithBackup(info: NostrKeyInfo): Promise<string> {
  const check = await keys.signEventWithKeyInfo(
    { kind: 20000, content: '', tags: [], created_at: Math.floor(Date.now() / 1000) },
    info,
  )
  if (check.pubkey !== info.pubkey || !verifyEvent(check as Event)) throw new Error('backup does not match passkey')
  for (const other of keys.findKeyInfosByCredentialId(info.credentialId)) {
    if (other.pubkey !== info.pubkey) keys.removeKeyInfo(other.pubkey, other.credentialId)
  }
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

export function useKeyInfo(info: NostrKeyInfo): string {
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

/** unknown のとき、ユーザーが選んだ場合だけ、このパスキーから直接モードの鍵を作る。 */
export async function deriveFromPasskey(credentialId: string): Promise<string> {
  const bytes = new Uint8Array(credentialId.match(/../g)!.map((b) => parseInt(b, 16)))
  const info = await keys.createNostrKey(bytes)
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

/**
 * 既存の秘密鍵の取り込み（wrap モード）。まだ current にはしない。
 * バックアップのファイルを保存してから finishImport() で完了にする。
 */
export async function importSecretKey(seckey: Uint8Array): Promise<NostrKeyInfo> {
  try {
    const credentialId = await keys.createPasskey({
      rp: { name: 'リレー', id: rpIdFor(location.hostname) },
      user: { name: 'リレー', displayName: 'リレー' },
    })
    return await keys.importNostrKey(seckey, credentialId)
  } finally {
    seckey.fill(0)
  }
}

export function finishImport(info: NostrKeyInfo): string {
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

export function isKeyInfo(v: unknown): v is NostrKeyInfo {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.credentialId === 'string' && typeof o.pubkey === 'string' && typeof o.salt === 'string'
}

export function backupCurrent(): NostrKeyInfo | null {
  // 拡張機能で入っている人の鍵は、ここにはない（端末に残った別の鍵を渡さない）
  return usingExtension() ? null : keys.backupKeyInfo()
}

/** サインアウト：clearCurrentKeyInfo()。clearStoredKeyInfo() は使わない。 */
export function signOut() {
  localStorage.removeItem(METHOD_KEY)
  keys.clearCurrentKeyInfo()
}
