// 状態と保存（platform.safari）、読み込み（flow.publish, flow.delete）、保存と削除の依頼。
// 書き込みは saveList と requestDeletion だけ。どちらもユーザーが押したときにだけ呼ばれる。

import type { Event } from 'nostr-tools'
import { blobRef, blossomOrigins, blossomUrls, mergeProfile } from './format'
import { EVENT_GROUPS, groupOf, type EventGroup } from './backup'
import { sign } from './keys'
import { forgetPictures } from './pictures'
import { buildListTags, deletionTemplate, LISTS, parseList, type Entry, type ListKind } from './lists'
import {
  AGGREGATORS,
  cleanProfile,
  indexers,
  fetchReplaceable,
  fetchReplaceables,
  publish,
  queryEach,
  queryEachPaged,
  verifyNip05,
  type Found,
  type Profile,
} from './relays'

export interface State {
  me: string | null
  profile: Profile | null
  /** 自分の kind:0（編集の元。知らない項目を残すため）。 */
  profileEvent: Event | null
  /** undefined：まだ読んでいない、null：見つからなかった。 */
  lists: Map<ListKind, Event | null>
  events: Map<string, Found>
  /** バックアップで集めて端末に保管したもの（flow.backup）。一覧では events と合わせて出す。 */
  archived: Map<string, Found>
  /** 自分の kind:5 が指しているイベント。 */
  deleted: Set<string>
  /** Blossom の許可リスト（kind:10063 の server、オリジン）。公開していなければ空。 */
  blossomServers: string[]
  eventsLoaded: boolean
  eventsLoading: boolean
  eventsDone: boolean
  listsLoading: boolean
}

export const state: State = {
  me: null,
  profile: null,
  profileEvent: null,
  lists: new Map(),
  events: new Map(),
  archived: new Map(),
  deleted: new Set(),
  blossomServers: [],
  eventsLoaded: false,
  eventsLoading: false,
  eventsDone: false,
  listsLoading: false,
}

const listeners = new Set<() => void>()
export function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
let scheduled = false
/** 一覧の中身（events、archived）が変わるたびに上がる番号。進み具合の知らせでは並べ直さない。 */
let dataVersion = 0
export function eventsChanged() {
  dataVersion++
}
function changed() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    for (const fn of listeners) fn()
  })
}

// ── 端末への保存（鍵ごと） ──

const cacheKey = (pk: string) => `relay:cache:${pk}`
/** 端末に残す投稿の数（写真はすべて残す）。 */
const MAX_CACHED_NOTES = 300

interface Cache {
  profile: Profile | null
  profileEvent?: Event | null
  lists: Record<string, Event | null>
  events: Found[]
  deleted: string[]
  blossomServers?: string[]
}

function saveCache() {
  if (!state.me) return
  // 写真はすべて、文字だけの投稿は新しいものから MAX_CACHED_NOTES 件
  const all = sortedEvents()
  const pics = new Set(photos().map((f) => f.event.id))
  let notesLeft = MAX_CACHED_NOTES
  const events = all.filter((f) => pics.has(f.event.id) || notesLeft-- > 0)
  const c: Cache = {
    profile: state.profile,
    profileEvent: state.profileEvent,
    lists: Object.fromEntries([...state.lists].map(([k, v]) => [String(k), v])),
    events,
    deleted: [...state.deleted],
    blossomServers: state.blossomServers,
  }
  try {
    localStorage.setItem(cacheKey(state.me), JSON.stringify(c))
  } catch {
    // 容量が足りなければ、写真と新しい投稿50件だけにして、もう一度
    let left = 50
    c.events = events.filter((f) => pics.has(f.event.id) || left-- > 0)
    try {
      localStorage.setItem(cacheKey(state.me), JSON.stringify(c))
    } catch {
      /* それでも足りなければ保存しない */
    }
  }
}

export function start(pubkey: string) {
  state.me = pubkey
  try {
    const c = JSON.parse(localStorage.getItem(cacheKey(pubkey)) ?? 'null') as Cache | null
    if (c) {
      state.profile = c.profile
      state.profileEvent = c.profileEvent ?? null
      for (const [k, v] of Object.entries(c.lists ?? {})) state.lists.set(Number(k) as ListKind, v)
      for (const f of c.events ?? []) state.events.set(f.event.id, f)
      state.deleted = new Set(c.deleted ?? [])
      state.blossomServers = c.blossomServers ?? []
      state.eventsLoaded = state.events.size > 0
    }
  } catch {
    /* 壊れた保存は捨てる */
  }
  eventsChanged()
  changed()
}

export function forget(pubkey: string) {
  localStorage.removeItem(cacheKey(pubkey))
  void forgetPictures()
  state.me = null
  state.profile = null
  state.profileEvent = null
  state.lists.clear()
  state.events.clear()
  state.archived = new Map()
  state.deleted.clear()
  state.blossomServers = []
  state.eventsLoaded = state.eventsLoading = state.eventsDone = false
  lastEventRelays = ''
}

// ── 読み取り ──

export function entriesOf(kind: ListKind): Entry[] {
  return parseList(kind, state.lists.get(kind) ?? null)
}

/** 自分の 10002 のリレー（mode：書き込み用、読み込み用、両方）。 */
export function outbox(event = state.lists.get(10002) ?? null): string[] {
  return parseList(10002, event)
    .filter((e) => e.write)
    .map((e) => e.url)
}
function allNip65(): string[] {
  return entriesOf(10002).map((e) => e.url)
}

/** すべてのカードに出てくるリレー（状態を確かめる対象）。 */
export function allListedRelays(): string[] {
  const out = new Set<string>()
  for (const l of LISTS) for (const e of entriesOf(l.kind)) out.add(e.url)
  for (const u of indexers()) out.add(u)
  return [...out]
}

/** 読み込み中なら、その読み込みを待つ。 */
let listsInFlight: Promise<void> | null = null
export function refreshLists(): Promise<void> {
  if (!state.me) return Promise.resolve()
  if (!listsInFlight) listsInFlight = fetchLists().finally(() => (listsInFlight = null))
  return listsInFlight
}

async function fetchLists() {
  const me = state.me
  if (!me) return
  state.listsLoading = true
  changed()
  try {
    const got = await fetchReplaceables(me, [0, ...LISTS.map((l) => l.kind), 10063], outbox())
    if (state.me !== me) return
    const kind0 = got.get(0)
    if (kind0 && (!state.profileEvent || kind0.created_at >= state.profileEvent.created_at)) {
      state.profileEvent = kind0
      const p = cleanProfile(kind0.content)
      p.nip05Verified = state.profile?.nip05 === p.nip05 ? state.profile?.nip05Verified : false
      state.profile = p
      if (p.nip05)
        void verifyNip05(me, p.nip05).then((ok) => {
          if (state.me === me && state.profile) {
            state.profile.nip05Verified = ok
            saveCache()
            changed()
          }
        })
    }
    // Blossom の許可リスト。取れたときだけ入れ替える（取り逃しで写真が消えないように）
    const servers = got.get(10063)
    if (servers) state.blossomServers = blossomOrigins(servers.tags)
    for (const l of LISTS) {
      const fresh = got.get(l.kind) ?? null
      const cur = state.lists.get(l.kind)
      // 取り逃したときに、手元の新しいものを古いもので消さない
      if (!cur || !fresh || fresh.created_at >= cur.created_at) state.lists.set(l.kind, fresh ?? cur ?? null)
    }
    saveCache()
  } finally {
    state.listsLoading = false
    changed()
  }
  // 探したあとで 10002 が変わっていたら、写真と投稿を探し直す
  if (state.eventsLoaded && lastEventRelays && lastEventRelays !== eventRelays().join(' ')) void loadEvents()
}

/** 写真と投稿を探すリレー：自分の 10002 のすべて（読み・書きとも）とアグリゲーター（flow.delete）。 */
export function eventRelays(): string[] {
  return [...new Set([...allNip65(), ...indexers()])]
}

/** 前回、写真と投稿を探したリレー。10002 が変わったら探し直す。 */
let lastEventRelays = ''

/** 1回の読み込みで、リレーごとに重ねるページ（1ページ最大500件）。 */
const EVENT_PAGES = 4

/**
 * 写真と投稿（kind:1、kind:20）と、自分の削除の依頼（kind:5）。more なら、いまより前を続けて読む。
 * 10002 をまだ読んでいなければ、先に読む（読む前に探すと、アグリゲーターにしか問い合わせない）。
 * kind:20 と kind:1 は別々に、リレーごとにページを重ねて読む。まとめて新しい順に少しだけ読むと、
 * 文字だけの投稿に押し出されて、写真が数件しか出ない。
 */
export async function loadEvents(more = false) {
  const me = state.me
  if (!me || state.eventsLoading) return
  if (!state.lists.has(10002) || state.listsLoading) await refreshLists()
  if (state.me !== me || state.eventsLoading) return
  state.eventsLoading = true
  changed()
  try {
    const relays = eventRelays()
    if (!more) lastEventRelays = relays.join(' ')
    const oldestOf = (kind: number) =>
      sortedEvents()
        .filter((f) => f.event.kind === kind)
        .at(-1)?.event.created_at
    const filterFor = (kind: number) => {
      const until = more ? oldestOf(kind) : undefined
      return until !== undefined ? { kinds: [kind], authors: [me], until } : { kinds: [kind], authors: [me] }
    }
    const [pictures, texts, deletions] = await Promise.all([
      queryEachPaged(relays, filterFor(20), { pages: EVENT_PAGES }),
      queryEachPaged(relays, filterFor(1), { pages: EVENT_PAGES }),
      more ? Promise.resolve(null) : queryEach(relays, { kinds: [5], authors: [me], limit: 500 }, 4000),
    ])
    if (state.me !== me) return
    const found = new Map([...texts.found, ...pictures.found])
    for (const [id, f] of found) {
      if (f.event.pubkey !== me) continue
      const cur = state.events.get(id)
      // 前に見つかったリレーは、取り直したら見つからなかったリレーとして入れ替える（最初の読み込みだけ）
      state.events.set(id, cur && more ? { event: f.event, relays: [...new Set([...cur.relays, ...f.relays])] } : f)
    }
    if (!more && found.size) {
      // 今回読んだ範囲（kind ごとに、見つかったいちばん古いものより新しい）で見つからなかった保存済みのものは、消えたとみなす
      for (const [kind, part] of [
        [20, pictures],
        [1, texts],
      ] as const) {
        if (!part.found.size) continue
        const floor = Math.min(...[...part.found.values()].map((f) => f.event.created_at))
        for (const [id, f] of state.events)
          if (f.event.kind === kind && !part.found.has(id) && f.event.created_at > floor) state.events.delete(id)
      }
    }
    if (deletions) {
      for (const f of deletions.values()) {
        if (f.event.pubkey !== me) continue
        for (const t of f.event.tags) if (t[0] === 'e' && t[1]) state.deleted.add(t[1])
      }
    }
    // どちらも、どのリレーでも終わりまで届いたら、これより前はない
    state.eventsDone = pictures.complete && texts.complete
    state.eventsLoaded = true
    eventsChanged()
    saveCache()
  } finally {
    state.eventsLoading = false
    changed()
  }
}

/** リレーから読んだものだけ、新しい順（端末の保存と、続きを読む起点に使う）。 */
export function sortedEvents(): Found[] {
  return [...state.events.values()].sort((a, b) => b.event.created_at - a.event.created_at)
}

/** id のイベント（リレーから読んだもの、なければ保管したもの）。 */
export function findEvent(id: string): Found | undefined {
  return state.events.get(id) ?? state.archived.get(id)
}

let groupsMemo: { key: string; groups: Map<EventGroup, Found[]> } | null = null

/**
 * 一覧に出すすべて（pattern.events）：リレーから読んだものと、バックアップで保管したもの。
 * 同じイベントは1つにまとめ、見つかったリレーを合わせる。種類ごとに分けて、新しい順。
 * 変わったときだけ並べ直す（1万件を、描くたびに並べ直さない）。
 */
export function eventGroups(): Map<EventGroup, Found[]> {
  // changed() を通らずに中身が入れ替わったときも（サインアウトなど）、数とサーバーが変われば並べ直す
  const key = `${dataVersion} ${state.me} ${state.events.size} ${state.archived.size} ${state.blossomServers.join(' ')}`
  if (groupsMemo && groupsMemo.key === key) return groupsMemo.groups
  const all = new Map<string, Found>()
  for (const [id, f] of state.archived) all.set(id, f)
  for (const [id, f] of state.events) {
    const a = all.get(id)
    all.set(id, a ? { event: f.event, relays: [...new Set([...f.relays, ...a.relays])] } : f)
  }
  const groups = new Map<EventGroup, Found[]>(EVENT_GROUPS.map((g) => [g, []]))
  const sorted = [...all.values()].filter((f) => f.event.pubkey === state.me || !state.me)
  sorted.sort((a, b) => b.event.created_at - a.event.created_at || (a.event.id < b.event.id ? -1 : 1))
  for (const f of sorted) groups.get(groupOf(f.event, state.blossomServers))!.push(f)
  groupsMemo = { key, groups }
  return groups
}
export const photos = () => eventGroups().get('pictures')!
/** 投稿：kind:1 のすべて（写真のある投稿も含む。写真の一覧にも出る）。 */
export const notes = () => {
  const g = eventGroups()
  return [...g.get('notes')!, ...g.get('pictures')!.filter((f) => f.event.kind === 1)].sort(
    (a, b) => b.event.created_at - a.event.created_at || (a.event.id < b.event.id ? -1 : 1),
  )
}
export const eventsOf = (group: EventGroup) => eventGroups().get(group)!

/**
 * 投稿を検索リレー（自分の 10007）で探す（NIP-50）。見つかった自分の kind:1 を一覧に足す。
 * 検索リレーがなければ何もしない（手元の一覧の絞り込みだけ）。返り値は見つかった数。
 */
export async function searchNotes(query: string): Promise<number> {
  const me = state.me
  const q = query.trim()
  const relays = entriesOf(10007).map((e) => e.url)
  if (!me || !q || !relays.length) return 0
  const found = await queryEach(relays, { kinds: [1], authors: [me], search: q, limit: 100 })
  if (state.me !== me) return 0
  let n = 0
  for (const [id, f] of found) {
    if (f.event.pubkey !== me || f.event.kind !== 1) continue
    const cur = state.events.get(id)
    state.events.set(id, cur ? { event: cur.event, relays: [...new Set([...cur.relays, ...f.relays])] } : f)
    n++
  }
  if (n) {
    eventsChanged()
    saveCache()
    changed()
  }
  return n
}

// ── 書き込み（ユーザーが押したときだけ） ──

export class ConflictError extends Error {}

/**
 * リストを保存する（flow.publish）。保存の直前に最新を取り直し、
 * 編集を始めたときより新しい版があれば上書きしない。知らないタグは残す。
 * 返り値は OK true を返したリレーの数。
 */
export async function saveList(kind: ListKind, entries: Entry[], startedFrom: Event | null): Promise<number> {
  const me = state.me
  if (!me) throw new Error('no key')
  const latest = await fetchReplaceable(me, kind, outbox())
  if (latest && latest.id !== startedFrom?.id && latest.created_at >= (startedFrom?.created_at ?? 0)) {
    state.lists.set(kind, latest)
    changed()
    throw new ConflictError()
  }
  const base = latest ?? startedFrom
  const now = Math.floor(Date.now() / 1000)
  const event = await sign({
    kind,
    created_at: Math.max(now, (base?.created_at ?? 0) + 1),
    content: base?.content ?? '',
    tags: buildListTags(kind, entries, base),
  })
  const targets = [...AGGREGATORS, ...outbox()]
  if (kind === 10002) targets.push(...outbox(event))
  const ok = await publish(targets, event)
  if (ok.length) {
    state.lists.set(kind, event)
    saveCache()
    changed()
  }
  return ok.length
}

/**
 * プロフィール（kind:0）を保存する（flow.profile）。保存の直前に最新を取り直し、
 * 編集を始めたときより新しい版があれば上書きしない。知らない項目とタグは残す。
 */
export async function saveProfile(fields: Record<string, string>, startedFrom: Event | null): Promise<number> {
  const me = state.me
  if (!me) throw new Error('no key')
  const latest = await fetchReplaceable(me, 0, outbox())
  if (latest && latest.id !== startedFrom?.id && latest.created_at >= (startedFrom?.created_at ?? 0)) {
    applyProfile(latest)
    throw new ConflictError()
  }
  const base = latest ?? startedFrom
  const now = Math.floor(Date.now() / 1000)
  const event = await sign({
    kind: 0,
    created_at: Math.max(now, (base?.created_at ?? 0) + 1),
    content: mergeProfile(base?.content ?? '', fields),
    tags: base?.tags ?? [],
  })
  const ok = await publish([...AGGREGATORS, ...outbox()], event)
  if (ok.length) applyProfile(event)
  return ok.length
}

function applyProfile(e: Event) {
  const me = state.me
  state.profileEvent = e
  const p = cleanProfile(e.content)
  p.nip05Verified = state.profile?.nip05 === p.nip05 ? state.profile?.nip05Verified : false
  state.profile = p
  if (me && p.nip05)
    void verifyNip05(me, p.nip05).then((ok) => {
      if (state.me === me && state.profile) {
        state.profile.nip05Verified = ok
        saveCache()
        changed()
      }
    })
  saveCache()
  changed()
}

/** 削除を依頼する（flow.delete）。返り値は OK true を返したリレーの数。 */
export async function requestDeletion(ids: string[]): Promise<number> {
  const me = state.me
  if (!me) throw new Error('no key')
  const items = ids.map((id) => findEvent(id)).filter((f): f is Found => !!f && f.event.pubkey === me)
  if (!items.length) return 0
  const template = deletionTemplate(
    me,
    items.map((f) => f.event),
  )
  const event = await sign(template)
  const targets = [...items.flatMap((f) => f.relays), ...outbox(), ...AGGREGATORS]
  const ok = await publish(targets, event)
  if (ok.length) {
    for (const f of items) state.deleted.add(f.event.id)
    saveCache()
    changed()
  }
  return ok.length
}

/**
 * 写真の画像を Blossom のサーバーから消すよう依頼する（BUD-12：DELETE /<sha256>、認証は kind:24242 の署名）。
 * ids の写真が指す画像のうち、消さない手元の投稿や写真がほかに使っているものは消さない。
 * 1つの画像につき、1つの認証イベント（BUD-12：x タグを複数にして複数を消さない）。
 */
export async function requestBlobDeletion(ids: string[]): Promise<{ ok: number; failed: number }> {
  const me = state.me
  if (!me) throw new Error('no key')
  const gone = new Set(ids)
  const used = new Set<string>()
  for (const f of [...state.events.values(), ...state.archived.values()]) {
    if (gone.has(f.event.id)) continue
    for (const u of blossomUrls(f.event, state.blossomServers)) {
      const r = blobRef(u)
      if (r) used.add(`${r.origin} ${r.sha256}`)
    }
  }
  const targets = new Map<string, { origin: string; sha256: string }>()
  for (const id of ids) {
    const f = findEvent(id)
    if (!f || f.event.pubkey !== me) continue
    for (const u of blossomUrls(f.event, state.blossomServers)) {
      const r = blobRef(u)
      const key = r && `${r.origin} ${r.sha256}`
      if (r && key && !used.has(key)) targets.set(key, r)
    }
  }
  let ok = 0
  let failed = 0
  for (const { origin, sha256 } of targets.values()) {
    // 署名できなければ（取り消しを含む）、残りは依頼していないものとして数える
    let auth: string
    try {
      const now = Math.floor(Date.now() / 1000)
      const signed = await sign({
        kind: 24242,
        created_at: now,
        content: '写真を削除',
        tags: [
          ['t', 'delete'],
          ['x', sha256],
          ['expiration', String(now + 60)],
        ],
      })
      auth = 'Nostr ' + btoa(JSON.stringify(signed))
    } catch {
      failed += targets.size - ok - failed
      break
    }
    try {
      const res = await fetch(`${origin}/${sha256}`, {
        method: 'DELETE',
        headers: { Authorization: auth },
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (res.ok) ok++
      else failed++
    } catch {
      failed++
    }
  }
  return { ok, failed }
}

export function notify() {
  changed()
}
