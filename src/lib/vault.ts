// 自分のイベントの保管庫（flow.backup）。この端末の IndexedDB に、鍵（公開鍵）ごとに置く。
// localStorage は容量が小さい（数MB）ので使わない。ホーム画面に追加した Safari のアプリでは、
// 使わなくても7日で消える決まりの外にあり、navigator.storage.persist() も求める。

import type { Event } from 'nostr-tools'

const DB = 'relay-vault'
const VERSION = 2

interface Meta {
  pubkey: string
  collectedAt: number
  /** 最後に集めたとき、問い合わせたリレーと、応答したリレー */
  asked: string[]
  answered: string[]
  /** 読める上限まで読んでも、古いほうの終わりに届かなかったリレー */
  stopped?: string[]
}

let dbp: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('events')) {
        const s = db.createObjectStore('events', { keyPath: 'id' })
        s.createIndex('pubkey', 'pubkey')
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'pubkey' })
      // v2：イベントごとに、見つかったリレー（一覧の詳細と、削除の依頼の送り先に使う）
      if (!db.objectStoreNames.contains('seen')) {
        const s = db.createObjectStore('seen', { keyPath: 'id' })
        s.createIndex('pubkey', 'pubkey')
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      dbp = null
      reject(req.error)
    }
  })
  return dbp
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })

const result = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

/** その鍵の保管したイベントをすべて。 */
export async function readVault(pubkey: string): Promise<Event[]> {
  const db = await open()
  const tx = db.transaction('events', 'readonly')
  return result(tx.objectStore('events').index('pubkey').getAll(pubkey)) as Promise<Event[]>
}

/** その鍵の、イベントごとの見つかったリレー。 */
export async function readSeen(pubkey: string): Promise<Map<string, string[]>> {
  const db = await open()
  const tx = db.transaction('seen', 'readonly')
  const rows = (await result(tx.objectStore('seen').index('pubkey').getAll(pubkey))) as { id: string; relays: string[] }[]
  return new Map(rows.map((r) => [r.id, r.relays]))
}

/**
 * その鍵の保管を、events で丸ごと置き換える（選び直したあと）。
 * seen を渡せば、イベントごとの見つかったリレーも置き換える（events にないものは消す）。
 */
export async function replaceVault(
  pubkey: string,
  events: Event[],
  meta: Omit<Meta, 'pubkey'>,
  seen?: Map<string, string[]>,
): Promise<void> {
  const db = await open()
  const tx = db.transaction(['events', 'meta', 'seen'], 'readwrite')
  const store = tx.objectStore('events')
  const keep = new Set(events.map((e) => e.id))
  const old = (await result(store.index('pubkey').getAllKeys(pubkey))) as string[]
  for (const id of old) if (!keep.has(id)) store.delete(id)
  for (const e of events) store.put(e)
  tx.objectStore('meta').put({ pubkey, ...meta })
  if (seen) {
    const ss = tx.objectStore('seen')
    const oldSeen = (await result(ss.index('pubkey').getAllKeys(pubkey))) as string[]
    for (const id of oldSeen) if (!keep.has(id)) ss.delete(id)
    for (const e of events) {
      const relays = seen.get(e.id)
      if (relays?.length) ss.put({ id: e.id, pubkey, relays })
    }
  }
  await done(tx)
}

export async function readMeta(pubkey: string): Promise<Meta | null> {
  const db = await open()
  const tx = db.transaction('meta', 'readonly')
  return ((await result(tx.objectStore('meta').get(pubkey))) as Meta | undefined) ?? null
}

/** サインアウト：その鍵の保管を消す。 */
export async function clearVault(pubkey: string): Promise<void> {
  const db = await open()
  const tx = db.transaction(['events', 'meta', 'seen'], 'readwrite')
  const store = tx.objectStore('events')
  for (const id of (await result(store.index('pubkey').getAllKeys(pubkey))) as string[]) store.delete(id)
  const ss = tx.objectStore('seen')
  for (const id of (await result(ss.index('pubkey').getAllKeys(pubkey))) as string[]) ss.delete(id)
  tx.objectStore('meta').delete(pubkey)
  await done(tx)
}

/** 端末の保存を消されにくくするよう、ブラウザに求める（返事は待たない）。 */
export function askPersist() {
  void navigator.storage?.persist?.().catch(() => false)
}
