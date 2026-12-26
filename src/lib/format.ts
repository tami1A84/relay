// 文字の整え方：名前、頭文字、Nostr ID、リレーURL、時刻、画像のURL。
// DOM に触れないので node のテストからも使える。

import { npubEncode } from 'nostr-tools/nip19'

const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' })

/** 改行と制御文字を取り除いて1行にする（foundation.identity）。 */
export function oneLine(s: string, max = 64): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = s
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const parts = [...segmenter.segment(cleaned)].map((x) => x.segment)
  return parts.length > max ? parts.slice(0, max).join('') + '…' : cleaned
}

/** 本文：制御文字（改行とタブを除く）を取り除き、長さを抑える。 */
export function cleanBody(s: string, max = 4000): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = s.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
  return cleaned.length > max ? cleaned.slice(0, max) + '…' : cleaned
}

export function npub(pubkey: string): string {
  return npubEncode(pubkey)
}

/** 省略した Nostr ID：npub1q3…8xk2 */
export function shortNpub(pubkey: string): string {
  const n = npubEncode(pubkey)
  return `${n.slice(0, 9)}…${n.slice(-4)}`
}

export interface ProfileLike {
  display_name?: string
  name?: string
  nip05?: string
  nip05Verified?: boolean
}

/** 名前の優先順位：display_name → name → 確認済みアドレスの@より前 → 省略した Nostr ID。 */
export function displayName(pubkey: string, p?: ProfileLike | null): string {
  for (const v of [p?.display_name, p?.name]) {
    if (typeof v === 'string') {
      const s = oneLine(v)
      if (s) return s
    }
  }
  if (p?.nip05 && p.nip05Verified) {
    const local = oneLine(p.nip05.split('@')[0] ?? '')
    if (local && local !== '_') return local
  }
  return shortNpub(pubkey)
}

/** 名前の1文字目（書記素）。 */
export function initial(name: string): string {
  const first = segmenter.segment(name)[Symbol.iterator]().next()
  return first.done ? '' : first.value.segment
}

/**
 * リレーURLをそろえる。wss://（と ws://localhost）だけ。ホストは小文字、末尾の / は取る。
 * 受け付けないものは null。
 */
export function relayUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let v = raw.trim()
  if (!v) return null
  if (!/^[a-z]+:\/\//i.test(v)) v = `wss://${v}`
  let u: URL
  try {
    u = new URL(v)
  } catch {
    return null
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol !== 'wss:' && !(u.protocol === 'ws:' && local)) return null
  if (!u.hostname || u.username || u.password || u.hash) return null
  if (!local && !u.hostname.includes('.')) return null
  const path = u.pathname.replace(/\/+$/, '')
  return `${u.protocol}//${u.host.toLowerCase()}${path}${u.search}`
}

/** 画面に出すリレーの名前：wss:// を省く。 */
export function relayLabel(url: string): string {
  return url.replace(/^wss:\/\//, '')
}

export function httpsOnly(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 2000) return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** 日時：今日は「12:40」、昨日は「昨日 12:40」、今年は「12/01」、それより前は「2025/12/01」。 */
export function timeLabel(sec: number, now = new Date()): string {
  const d = new Date(sec * 1000)
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86400000)
  const hm = `${d.getHours()}:${pad2(d.getMinutes())}`
  if (days <= 0) return hm
  if (days === 1) return `昨日 ${hm}`
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}/${pad2(d.getDate())}`
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`
}

/** 詳細の日時：「2026年12月21日 17:04」。 */
export function fullTime(sec: number): string {
  const d = new Date(sec * 1000)
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${pad2(d.getMinutes())}`
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|heic)(\?[^\s]*)?$/i

/** イベントの画像のURL（imeta の url、kind:20 と kind:1 の本文の画像URL）。https だけ。 */
export function imageUrls(event: { kind: number; content: string; tags: string[][] }): string[] {
  const out: string[] = []
  const add = (u: string | null) => {
    if (u && !out.includes(u)) out.push(u)
  }
  for (const t of event.tags) {
    if (t[0] !== 'imeta') continue
    let url: string | null = null
    let mime = ''
    for (const part of t.slice(1)) {
      if (part.startsWith('url ')) url = httpsOnly(part.slice(4).trim())
      if (part.startsWith('m ')) mime = part.slice(2).trim()
    }
    if (url && (mime.startsWith('image/') || IMAGE_EXT.test(new URL(url).pathname) || event.kind === 20)) add(url)
  }
  for (const m of event.content.matchAll(/https:\/\/[^\s<>"']+/g)) {
    const url = httpsOnly(m[0])
    if (url && IMAGE_EXT.test(new URL(url).pathname)) add(url)
  }
  return out
}

const BLOB_PATH = /^\/([0-9a-f]{64})(\.[a-z0-9]+)?$/i

/** Blossom の画像のURLから、オリジンと sha256 を取り出す（/<sha256> の形でなければ null）。 */
export function blobRef(url: string): { origin: string; sha256: string } | null {
  const u = new URL(url)
  const m = BLOB_PATH.exec(u.pathname)
  return m ? { origin: u.origin, sha256: m[1]!.toLowerCase() } : null
}

/** Blossom の許可リスト（kind:10063 の server タグ）のオリジン。https だけ、順番どおり。 */
export function blossomOrigins(tags: string[][]): string[] {
  const out: string[] = []
  for (const t of tags) {
    if (t[0] !== 'server' || !t[1]) continue
    try {
      const u = new URL(t[1].trim())
      if (u.protocol === 'https:' && !out.includes(u.origin)) out.push(u.origin)
    } catch {
      /* 壊れた URL は飲む */
    }
  }
  return out
}

/** Blossom のサーバーにある画像のURL：許可リストのオリジンで、パスが `/<sha256>`（拡張子つき可）。 */
export function blossomUrls(event: { kind: number; content: string; tags: string[][] }, origins: string[]): string[] {
  return imageUrls(event).filter((u) => {
    const url = new URL(u)
    return origins.includes(url.origin) && BLOB_PATH.test(url.pathname)
  })
}

/** 写真として扱うか（flow.delete）：kind:20 か kind:1 で、Blossom の画像が1つ以上あるもの。 */
export function isPhoto(event: { kind: number; content: string; tags: string[][] }, origins: string[]): boolean {
  if (event.kind !== 20 && event.kind !== 1) return false
  return blossomUrls(event, origins).length > 0
}

/** 本文から画像のURLを抜いた文（投稿の行のプレビュー用）。 */
export function textWithoutImages(event: { kind: number; content: string; tags: string[][] }): string {
  let s = event.content
  for (const u of imageUrls(event)) s = s.split(u).join('')
  return s.replace(/\n{3,}/g, '\n\n').trim()
}

/** 編集できるプロフィールの項目（flow.profile）。順も画面の順。 */
export const PROFILE_FIELDS = [
  { key: 'display_name', label: '名前', type: 'text', max: 100 },
  { key: 'name', label: 'ユーザー名', type: 'text', max: 100 },
  { key: 'about', label: '自己紹介', type: 'textarea', max: 2000 },
  { key: 'picture', label: '写真のURL', type: 'url', max: 2000 },
  { key: 'banner', label: 'バナーのURL', type: 'url', max: 2000 },
  { key: 'website', label: 'ウェブサイト', type: 'url', max: 2000 },
  { key: 'nip05', label: '確認済みアドレス', type: 'email', max: 200 },
  { key: 'lud16', label: 'ライトニングアドレス', type: 'email', max: 200 },
] as const

export type ProfileKey = (typeof PROFILE_FIELDS)[number]['key']

/** kind:0 の content から、編集できる項目の文字列を取り出す。 */
export function profileFields(content: string): Record<ProfileKey, string> {
  let data: Record<string, unknown> = {}
  try {
    const v = JSON.parse(content)
    if (v && typeof v === 'object' && !Array.isArray(v)) data = v
  } catch {
    /* 壊れたプロフィールは空として扱う */
  }
  const out = {} as Record<ProfileKey, string>
  for (const f of PROFILE_FIELDS) out[f.key] = typeof data[f.key] === 'string' ? (data[f.key] as string) : ''
  return out
}

/**
 * 元の content に、編集した項目を重ねる。知らない項目は残す。空にした項目は消す。
 * 名前を変えたら、古い displayName（キャメルケース）も同じ値にそろえる。
 */
export function mergeProfile(content: string, fields: Record<string, string>): string {
  let data: Record<string, unknown> = {}
  try {
    const v = JSON.parse(content)
    if (v && typeof v === 'object' && !Array.isArray(v)) data = { ...v }
  } catch {
    /* 壊れていれば作り直す */
  }
  for (const f of PROFILE_FIELDS) {
    if (!(f.key in fields)) continue
    const v = (fields[f.key] ?? '').trim().slice(0, f.max)
    if (v) data[f.key] = v
    else delete data[f.key]
  }
  if ('display_name' in fields && 'displayName' in data) {
    if (data.display_name) data.displayName = data.display_name
    else delete data.displayName
  }
  return JSON.stringify(data)
}

/** 入力の確かめ：URLの項目は https だけ、アドレスは name@domain。問題がなければ null。 */
export function profileFieldError(key: ProfileKey, raw: string): string | null {
  const v = raw.trim()
  if (!v) return null
  const f = PROFILE_FIELDS.find((x) => x.key === key)!
  if (f.type === 'url' && !httpsOnly(v)) return `${f.label}は https:// で始まるURLにしてください。`
  const address = key === 'nip05' ? /^([^@\s]+@)?[^@\s]+\.[^@\s]+$/ : /^[^@\s]+@[^@\s]+\.[^@\s]+$/
  if (f.type === 'email' && !address.test(v)) return `${f.label}は name@example.com の形にしてください。`
  return null
}

/** 検索のための正規化：全角半角をそろえ（NFKC）、小文字にする。 */
export function normalizeForSearch(s: string): string {
  return s.normalize('NFKC').toLowerCase()
}

/** 空白で区切った語がすべて含まれるか（投稿の検索、pattern.events）。空の問いは常に true。 */
export function matchesQuery(text: string, query: string): boolean {
  const terms = normalizeForSearch(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return true
  const t = normalizeForSearch(text)
  return terms.every((w) => t.includes(w))
}

/** 一覧の行の見出しに使う、イベントの種類の名前（foundation.voice：画面に「kind」と書かない）。 */
const KIND_NAMES: Record<number, string> = {
  0: 'プロフィール',
  1: '投稿',
  3: 'フォロー',
  4: 'メッセージ',
  5: '削除の依頼',
  6: 'リポスト',
  7: 'リアクション',
  16: 'リポスト',
  20: '写真',
  1063: 'ファイル',
  1111: 'コメント',
  1984: '通報',
  9734: 'ザップの依頼',
  10000: 'ミュート',
  10001: 'ピン留め',
  10002: 'リレー',
  10003: 'ブックマーク',
  10006: 'ブロックしたリレー',
  10007: '検索のリレー',
  10015: '興味',
  10030: '絵文字',
  10050: 'メッセージの受信用',
  10063: 'Blossom のサーバー',
  30000: 'フォローのセット',
  30001: 'リスト',
  30002: 'リレーのセット',
  30003: 'ブックマークのセット',
  30008: 'バッジ',
  30023: '長文',
  30024: '長文の下書き',
  30030: '絵文字のセット',
  30078: 'アプリのデータ',
  30311: 'ライブ',
  30315: 'ステータス',
  31922: '予定',
  31923: '予定',
  31924: 'カレンダー',
  31925: '出欠',
}

export function kindName(kind: number): string {
  return KIND_NAMES[kind] ?? `種類 ${kind}`
}

/** 中身を見せない種類（暗号化されたもの、アプリの内部データ）。 */
const HIDDEN_CONTENT = new Set([4, 30078, 10000, 30000])

/**
 * 一覧の行の本文（pattern.events）。リポストは元の投稿の本文、長文は題名、
 * リアクションは絵文字（「+」は「いいね」）。暗号化されたものは出さない。
 */
export function eventPreview(e: { kind: number; content: string; tags: string[][] }): string {
  if (HIDDEN_CONTENT.has(e.kind)) return ''
  if (e.kind === 7) return e.content === '+' || e.content === '' ? 'いいね' : oneLine(e.content, 32)
  if (e.kind === 6 || e.kind === 16) {
    try {
      const inner = JSON.parse(e.content) as { content?: unknown }
      if (typeof inner.content === 'string') return oneLine(inner.content, 200)
    } catch {
      /* 本文のないリポスト */
    }
    return ''
  }
  const title = e.tags.find((t) => t[0] === 'title' || t[0] === 'name')?.[1]
  if (title) return oneLine(title, 200)
  return oneLine(e.content, 200)
}
