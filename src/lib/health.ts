// リレーの状態（flow.health）。この端末から WebSocket を開いた時間と、NIP-11 の情報。
// 測っていないリレーを、応答したように見せない。

import { httpsOnly } from './format'

export type Health =
  | { state: 'waiting' }
  | { state: 'ok'; ms: number; at: number }
  | { state: 'down'; at: number }

export interface RelayInfo {
  name?: string
  description?: string
  software?: string
  version?: string
  icon?: string
  supported_nips?: number[]
  auth_required?: boolean
  payment_required?: boolean
  restricted_writes?: boolean
}

const TIMEOUT = 6000
const PARALLEL = 6
const STALE = 60_000

const health = new Map<string, Health>()
const info = new Map<string, RelayInfo | null>()
const listeners = new Set<(url: string) => void>()
const queue: string[] = []
let running = 0

export function onHealth(fn: (url: string) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function emit(url: string) {
  for (const fn of listeners) fn(url)
}

export function healthOf(url: string): Health | undefined {
  return health.get(url)
}

export function infoOf(url: string): RelayInfo | null | undefined {
  return info.get(url)
}

/** 確かめる（同じリレーは1回、1分たったら測り直す）。 */
export function check(urls: string[], force = false) {
  const now = Date.now()
  for (const url of urls) {
    const h = health.get(url)
    if (h?.state === 'waiting' || queue.includes(url)) continue
    if (!force && h && 'at' in h && now - h.at < STALE) continue
    health.set(url, { state: 'waiting' })
    emit(url)
    queue.push(url)
  }
  pump()
}

function pump() {
  while (running < PARALLEL && queue.length) {
    const url = queue.shift()!
    running++
    void Promise.all([ping(url), fetchInfo(url)]).finally(() => {
      running--
      pump()
    })
  }
}

function ping(url: string): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now()
    let done = false
    let ws: WebSocket | null = null
    const finish = (h: Health) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try {
        ws?.close()
      } catch {
        /* 閉じられなくてもよい */
      }
      health.set(url, h)
      emit(url)
      resolve()
    }
    const timer = setTimeout(() => finish({ state: 'down', at: Date.now() }), TIMEOUT)
    try {
      ws = new WebSocket(url)
      ws.onopen = () => finish({ state: 'ok', ms: Math.round(performance.now() - start), at: Date.now() })
      ws.onerror = () => finish({ state: 'down', at: Date.now() })
    } catch {
      finish({ state: 'down', at: Date.now() })
    }
  })
}

async function fetchInfo(url: string) {
  if (info.has(url)) return
  const http = url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:')
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT)
  try {
    const res = await fetch(http, {
      headers: { Accept: 'application/nostr+json' },
      signal: ctl.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    info.set(url, res.ok ? cleanInfo(await res.json()) : null)
  } catch {
    info.set(url, null)
  } finally {
    clearTimeout(timer)
    emit(url)
  }
}

export function cleanInfo(v: unknown): RelayInfo | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const str = (x: unknown, max = 500) => (typeof x === 'string' && x.trim() ? x.slice(0, max) : undefined)
  const lim = (o.limitation && typeof o.limitation === 'object' ? o.limitation : {}) as Record<string, unknown>
  const nips = Array.isArray(o.supported_nips)
    ? o.supported_nips.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 10000).slice(0, 80)
    : undefined
  return {
    name: str(o.name, 100),
    description: str(o.description),
    software: str(o.software, 200),
    version: str(o.version, 60),
    icon: httpsOnly(o.icon) ?? undefined,
    supported_nips: nips,
    auth_required: lim.auth_required === true,
    payment_required: lim.payment_required === true,
    restricted_writes: lim.restricted_writes === true,
  }
}

/** 行に出す小さな印（flow.health）。 */
export function infoBadges(i: RelayInfo | null | undefined): string[] {
  if (!i) return []
  const out: string[] = []
  if (i.auth_required) out.push('要認証')
  if (i.payment_required) out.push('有料')
  if (i.restricted_writes) out.push('書き込み制限')
  return out
}
