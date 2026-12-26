// 自分のイベントの保管（flow.backup）。DOM にも通信にも触れない、選び方の決まりだけ。
// 集めたイベントは、すでに自分の鍵で署名済み。送り直すのに新しい署名は要らない（中身を変えないかぎり）。

import { isPhoto } from './format'
import type { Event } from 'nostr-tools'

const HEX64 = /^[0-9a-f]{64}$/

/** 置き換え可能（NIP-01）：0、3、10000〜19999 は kind ごとに最新だけ。 */
export const isReplaceable = (k: number) => k === 0 || k === 3 || (k >= 10000 && k < 20000)
/** 一時的（NIP-01）：20000〜29999 はリレーに残らないので保管しない。 */
export const isEphemeral = (k: number) => k >= 20000 && k < 30000
/** パラメーター付き置き換え可能（NIP-01）：30000〜39999 は kind と d ごとに最新だけ。 */
export const isAddressable = (k: number) => k >= 30000 && k < 40000

/** 置き換えの単位。置き換えないものは id。 */
export function slotOf(e: Event): string {
  if (isReplaceable(e.kind)) return `${e.kind}:${e.pubkey}`
  if (isAddressable(e.kind)) return `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')?.[1] ?? ''}`
  return e.id
}

/** NIP-40 の期限が過ぎているか。 */
export function isExpired(e: Event, now = Math.floor(Date.now() / 1000)): boolean {
  const t = e.tags.find((x) => x[0] === 'expiration')?.[1]
  const at = t ? Number(t) : NaN
  return Number.isFinite(at) && at <= now
}

/** NIP-70 の保護されたイベント（["-"]）。作者が認証したリレーにしか置けないので、ほかのリレーには送らない。 */
export const isProtected = (e: Event) => e.tags.some((t) => t[0] === '-' && t.length === 1)

/** 自分の削除の依頼（kind:5）が指すイベントの id と、置き換え可能なものの a（kind:pubkey:d）。 */
export function deletedBy(events: Event[], me: string): { ids: Set<string>; addrs: Map<string, number> } {
  const ids = new Set<string>()
  const addrs = new Map<string, number>()
  for (const e of events) {
    if (e.kind !== 5 || e.pubkey !== me) continue
    for (const t of e.tags) {
      if (t[0] === 'e' && t[1] && HEX64.test(t[1])) ids.add(t[1])
      // a は、その時刻までの版が消える（NIP-09）
      if (t[0] === 'a' && t[1]?.split(':')[1] === me) addrs.set(t[1], Math.max(addrs.get(t[1]) ?? 0, e.created_at))
    }
  }
  return { ids, addrs }
}

/**
 * 保管するイベントを選ぶ。作者が自分のもの、一時的・期限切れ・削除を依頼したものは除き、
 * 置き換え可能なものは最新だけ。削除の依頼（kind:5）そのものは残す（新しいリレーでも消えたままにするため）。
 */
export function selectForBackup(events: Event[], me: string, now = Math.floor(Date.now() / 1000)): Event[] {
  const mine = events.filter((e) => e && e.pubkey === me && HEX64.test(e.id) && !isEphemeral(e.kind) && !isExpired(e, now))
  const { ids, addrs } = deletedBy(mine, me)
  const bySlot = new Map<string, Event>()
  for (const e of mine) {
    if (e.kind !== 5 && ids.has(e.id)) continue
    const slot = slotOf(e)
    if (isAddressable(e.kind) || isReplaceable(e.kind)) {
      const cut = addrs.get(slot)
      if (cut !== undefined && e.created_at <= cut) continue
    }
    const cur = bySlot.get(slot)
    // 同じ時刻なら id の小さいほう（NIP-01）
    if (!cur || e.created_at > cur.created_at || (e.created_at === cur.created_at && e.id < cur.id)) bySlot.set(slot, e)
  }
  return [...bySlot.values()].sort((a, b) => a.created_at - b.created_at)
}

/** 新しいリレーに送るイベント：保管したもののうち、保護されたもの（NIP-70）を除く。古い順。 */
export function selectForBroadcast(events: Event[]): Event[] {
  return events.filter((e) => !isProtected(e)).sort((a, b) => a.created_at - b.created_at)
}

/** 10002 を前と後で比べて、新しく入ったリレー。 */
export function addedRelays(before: string[], after: string[]): string[] {
  const old = new Set(before)
  return after.filter((u) => !old.has(u))
}

/** 種類ごとの数（画面の内訳）。 */
/** 一覧と内訳の分け方（pattern.events）。 */
export const EVENT_GROUPS = ['notes', 'pictures', 'reactions', 'lists', 'deletions', 'other'] as const
export type EventGroup = (typeof EVENT_GROUPS)[number]

/**
 * イベントの分け方。写真は写真の画面と同じ決まり（flow.delete）：kind:20 と、Blossom の画像がある kind:1。
 * origins は自分の kind:10063 のサーバー。画像のある kind:1 は、内訳では投稿ではなく写真に数える。
 */
export function groupOf(e: { kind: number; content: string; tags: string[][] }, origins: string[] = []): EventGroup {
  if (e.kind === 20 || (e.kind === 1 && isPhoto(e, origins))) return 'pictures'
  if (e.kind === 1) return 'notes'
  if (e.kind === 7 || e.kind === 6 || e.kind === 16) return 'reactions'
  if (e.kind === 5) return 'deletions'
  if (e.kind === 0 || e.kind === 3 || isReplaceable(e.kind) || (isAddressable(e.kind) && e.kind !== 30023 && e.kind !== 30024))
    return 'lists'
  return 'other'
}

/** 内訳を数える（groupOf の分け方）。 */
export function countByGroup(events: Event[], origins: string[] = []): Record<EventGroup, number> {
  const c = { notes: 0, pictures: 0, reactions: 0, lists: 0, deletions: 0, other: 0 }
  for (const e of events) c[groupOf(e, origins)]++
  return c
}

/** 書き出すファイル（1行に1イベントの JSON、JSON Lines）。 */
export function toJsonl(events: Event[]): string {
  return events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '')
}
