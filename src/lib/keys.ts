// 鍵はパスキーが守る（flow.signin）。方式は「メッセージ」「連絡先」「ポスト」と同じ Nosskey。
// 秘密鍵をアプリのコードへ取り出さない。署名は NosskeyManager に任せる。

import type { NostrKeyInfo } from 'nosskey-sdk'
import type { Event, EventTemplate } from 'nostr-tools'
import { verifyEvent } from 'nostr-tools/pure'
import { Keys, otherPubkey, resumeExtension } from './signer'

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

/** 鍵を使う口。隠した入り口（signer.ts）から入っているときは、拡張機能か署名アプリに頼む。kinds は、このアプリが署名する種類。 */
export const keys = new Keys(
  {
    cacheOptions: { enabled: true, timeoutMs: 60 * 1000 },
    storageOptions: { enabled: true },
    prfOptions: {
      rpId: rpIdFor(location.hostname),
      userVerification: 'required',
      residentKey: 'required',
      requireResidentKey: true,
    },
  },
  { name: 'リレー', kinds: [0, 5, 10002, 10007, 10050, 24242] },
)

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

// 前に拡張機能で入った人（2026-12-26 まで）は、そのまま使えるように、いまの置き場所へ移す
try {
  const old = JSON.parse(localStorage.getItem('relay:signer') ?? 'null') as { method?: unknown; pubkey?: unknown } | null
  if (old?.method === 'nip07' && !otherPubkey()) resumeExtension(old.pubkey)
  localStorage.removeItem('relay:signer')
} catch {
  /* 壊れた値は無視 */
}

/** いまの鍵の公開鍵。 */
export function currentPubkey(): string | null {
  return otherPubkey() ?? keys.getCurrentKeyInfo()?.pubkey ?? null
}

/** 署名（Face IDで確認）。作者が自分の鍵と違えば受け取らない。 */
export async function sign(template: EventTemplate): Promise<Event> {
  const me = currentPubkey()
  if (!me) throw new Error('no key')
  const signed = (await keys.signEvent({ ...template, pubkey: me })) as Event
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
  return keys.backupKeyInfo()
}

/** サインアウト：clearCurrentKeyInfo()。clearStoredKeyInfo() は使わない。 */
export function signOut() {
  keys.clearCurrentKeyInfo()
}
