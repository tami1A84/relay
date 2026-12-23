// リレーとの通信（flow.publish, flow.delete）。
// 読み込みは REQ と CLOSE だけ。書き込みは、保存と削除の依頼のときだけ（ユーザーが押したとき）。

import { SimplePool } from 'nostr-tools/pool'
import type { Event, Filter } from 'nostr-tools'
import { isValid as nip05IsValid } from 'nostr-tools/nip05'
import { httpsOnly, relayUrl } from './format'

/**
 * インデクサーの初期値。読むときの一覧（indexers）の初期値であり、公開先（publish）にもこのまま使う。
 * 1か所だけだと古いイベントが返ることがあるので、まとめて問い合わせ、作者ごとにいちばん新しいものを使う。
 */
export const AGGREGATORS = [
  'wss://directory.yabu.me',
  'wss://yabu.me',
  'wss://purplepag.es',
  'wss://user.kindpag.es',
  'wss://indexer.coracle.social',
]

const INDEXERS_KEY = 'relay:indexers'

/**
 * 読むときのインデクサー。この端末で編集した一覧（なければ初期値）。
 * 公開先は AGGREGATORS のまま。インデクサーは公開しない（flow.publish）。
 */
export function indexers(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(INDEXERS_KEY) ?? 'null')
    if (Array.isArray(v)) return [...new Set(v.map((x) => relayUrl(x)).filter((x): x is string => !!x))]
  } catch {
    /* 壊れた保存は初期値に戻す */
  }
  return [...AGGREGATORS]
}

/** この端末に保存する（「保存」を押したときだけ呼ぶ）。 */
export function saveIndexers(urls: string[]) {
  localStorage.setItem(INDEXERS_KEY, JSON.stringify(urls))
}
/** 受信用のリレー（kind:10050）が空のときの候補（オーナーの決定、「メッセージ」と同じ）。 */
export const DEFAULT_INBOX = 'wss://yabu.me'

export const pool = new SimplePool({ enablePing: true, enableReconnect: true })

const uniq = (xs: string[]) => [...new Set(xs)]

/** いちばん新しいもの（同じ時刻なら id の小さいほう、NIP-01）。 */
export function newest<T extends { created_at: number; id: string }>(events: T[]): T | null {
  let best: T | null = null
  for (const e of events) {
    if (!best || e.created_at > best.created_at || (e.created_at === best.created_at && e.id < best.id)) best = e
  }
  return best
}

/** 置き換え可能なイベントの最新（アグリゲーター＋追加のリレー）。 */
export async function fetchReplaceable(pubkey: string, kind: number, extra: string[] = []): Promise<Event | null> {
  const events = await pool.querySync(uniq([...indexers(), ...extra]), { kinds: [kind], authors: [pubkey] }, { maxWait: 4000 })
  return newest(events.filter((e) => e.pubkey === pubkey && e.kind === kind))
}

/** 複数の kind をまとめて取り、kind ごとの最新を返す。 */
export async function fetchReplaceables(
  pubkey: string,
  kinds: number[],
  extra: string[] = [],
): Promise<Map<number, Event>> {
  const events = await pool.querySync(uniq([...indexers(), ...extra]), { kinds, authors: [pubkey] }, { maxWait: 4500 })
  const out = new Map<number, Event>()
  for (const k of kinds) {
    const e = newest(events.filter((x) => x.pubkey === pubkey && x.kind === k))
    if (e) out.set(k, e)
  }
  return out
}

export interface Profile {
  name?: string
  display_name?: string
  picture?: string
  nip05?: string
  nip05Verified?: boolean
}

export function cleanProfile(content: string): Profile {
  let data: Record<string, unknown> = {}
  try {
    const v = JSON.parse(content)
    if (v && typeof v === 'object') data = v
  } catch {
    /* 壊れたプロフィールは無視する */
  }
  const str = (v: unknown) => (typeof v === 'string' && v.length <= 1000 ? v : undefined)
  return {
    name: str(data.name),
    display_name: str(data.display_name),
    picture: httpsOnly(data.picture) ?? undefined,
    nip05: str(data.nip05),
  }
}

export async function verifyNip05(pubkey: string, nip05: string): Promise<boolean> {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(nip05) && !/^[^@\s]+\.[^@\s]+$/.test(nip05)) return false
  try {
    return await nip05IsValid(pubkey, (nip05.includes('@') ? nip05 : `_@${nip05}`) as `${string}@${string}`)
  } catch {
    return false
  }
}

/** 見つかったイベントと、見つかったリレー（flow.delete）。 */
export interface Found {
  event: Event
  relays: string[]
}

/** リレーごとに問い合わせて、どのリレーにあったかを覚える。 */
export async function queryEach(relays: string[], filter: Filter, maxWait = 5000): Promise<Map<string, Found>> {
  const out = new Map<string, Found>()
  await Promise.all(
    uniq(relays).map(async (url) => {
      try {
        const events = await pool.querySync([url], filter, { maxWait })
        for (const e of events) {
          const cur = out.get(e.id)
          if (cur) {
            if (!cur.relays.includes(url)) cur.relays.push(url)
          } else out.set(e.id, { event: e, relays: [url] })
        }
      } catch {
        /* 応答しないリレーは飛ばす */
      }
    }),
  )
  return out
}

/**
 * リレーごとに、until を下げながら読む（1回の上限 page、最大 pages 回）。
 * リレーの上限は1回の問い合わせごとにかかるので、多い kind はページを重ねないと古いものに届かない。
 * complete は、どのリレーも pages 回のうちに終わりまで届いた（空か、新しいものがなかった）とき true。
 */
export async function queryEachPaged(
  relays: string[],
  filter: Filter,
  opts: { page?: number; pages?: number; maxWait?: number } = {},
): Promise<{ found: Map<string, Found>; complete: boolean }> {
  const page = opts.page ?? 500
  const pages = opts.pages ?? 4
  const maxWait = opts.maxWait ?? 8000
  const found = new Map<string, Found>()
  let complete = true
  await Promise.all(
    uniq(relays).map(async (url) => {
      let until = filter.until
      const seen = new Set<string>()
      for (let i = 0; i < pages; i++) {
        let batch: Event[]
        try {
          batch = await pool.querySync([url], { ...filter, limit: page, ...(until !== undefined ? { until } : {}) }, { maxWait })
        } catch {
          return // 応答しないリレーは飛ばす
        }
        let oldest = Infinity
        let fresh = 0
        for (const e of batch) {
          oldest = Math.min(oldest, e.created_at)
          if (!seen.has(e.id)) {
            seen.add(e.id)
            fresh++
          }
          const cur = found.get(e.id)
          if (!cur) found.set(e.id, { event: e, relays: [url] })
          else if (!cur.relays.includes(url)) cur.relays.push(url)
        }
        // 何も返らない・新しいものがなければ、これより前はない。
        // リレーによって1回の上限（NIP-11 の max_limit）が page より小さいので、件数が page に届かなくても続ける
        if (!batch.length || !fresh || !Number.isFinite(oldest)) return
        // 同じ秒のイベントを取りこぼさないよう until は oldest のまま（重なりは id でまとまる）
        until = oldest
        if (i === pages - 1) complete = false
      }
    }),
  )
  return { found, complete }
}

/** 送る。OK true を返したリレーの一覧。timeoutMs のあいだ返らなければ、そこまでの分。 */
export async function publish(relays: string[], event: Event, timeoutMs = 12000): Promise<string[]> {
  const targets = uniq(relays)
  if (!targets.length) return []
  const ok: string[] = []
  const ps = pool.publish(targets, event, { maxWait: timeoutMs })
  await Promise.race([
    Promise.allSettled(ps.map((p, i) => p.then(() => void ok.push(targets[i]!)))),
    new Promise((r) => setTimeout(r, timeoutMs)),
  ])
  return ok
}
