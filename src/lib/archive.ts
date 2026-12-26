// 保管庫の状態と操作（flow.backup）：自分のイベントをリレーから集めて端末に保管し、ほかのリレーへ送り直す。
// 集めるのは読むだけ。送るのは、ユーザーが押したとき（保管庫の画面の「送る」と、リレーリストの保存のシートの「保存して送る」）だけ。

import type { Event } from 'nostr-tools'
import { verifyEvent } from 'nostr-tools/pure'
import { selectForBackup, selectForBroadcast } from './backup'
import { broadcast, queryEachPaged, type BroadcastResult, type Found } from './relays'
import { eventRelays, eventsChanged, notify, state } from './store'
import { askPersist, readMeta, readSeen, readVault, replaceVault } from './vault'

export interface Archive {
  pubkey: string | null
  events: Event[]
  collectedAt: number | null
  asked: string[]
  answered: string[]
  stopped: string[]
  /** イベントごとの、見つかったリレー */
  seen: Map<string, string[]>
  loaded: boolean
  /** いま動いていること（画面の1行） */
  busy: null | { kind: 'collect' | 'send'; text: string }
  /** 送った結果（リレーごと、新しいものが上） */
  results: BroadcastResult[]
}

export const archive: Archive = {
  pubkey: null,
  events: [],
  collectedAt: null,
  asked: [],
  answered: [],
  stopped: [],
  seen: new Map(),
  loaded: false,
  busy: null,
  results: [],
}

/** 1回の集めで、リレーごとに重ねるページ（1ページ最大500件）。 */
const COLLECT_PAGES = 200

/**
 * 保管したものを、一覧（写真・投稿・種類ごと）に出せるようにする（pattern.events）。
 * 一覧は、リレーから読んだもの（state.events）と、ここで渡す保管したものを合わせて出す。
 */
function share() {
  const out = new Map<string, Found>()
  for (const e of archive.events) out.set(e.id, { event: e, relays: archive.seen.get(e.id) ?? [] })
  state.archived = out
  eventsChanged()
}

/** 保管庫を開く（鍵が変わったら読み直す）。 */
export async function loadArchive(): Promise<void> {
  const me = state.me
  if (!me) return
  if (archive.pubkey === me && archive.loaded) return
  archive.pubkey = me
  archive.loaded = false
  try {
    const [events, meta, seen] = await Promise.all([readVault(me), readMeta(me), readSeen(me).catch(() => new Map<string, string[]>())])
    if (state.me !== me) return
    archive.events = events.sort((a, b) => a.created_at - b.created_at)
    archive.seen = seen
    archive.collectedAt = meta?.collectedAt ?? null
    archive.asked = meta?.asked ?? []
    archive.answered = meta?.answered ?? []
    archive.stopped = meta?.stopped ?? []
  } catch {
    archive.events = []
  }
  archive.loaded = true
  share()
  notify()
}

export function resetArchive() {
  Object.assign(archive, {
    pubkey: null,
    events: [],
    collectedAt: null,
    asked: [],
    answered: [],
    stopped: [],
    seen: new Map(),
    loaded: false,
    busy: null,
    results: [],
  })
  state.archived = new Map()
  eventsChanged()
}

function setBusy(b: Archive['busy']) {
  archive.busy = b
  notify()
}

/**
 * 自分のイベントを、自分の 10002 のすべてのリレーとインデクサーから集めて保管する。
 * 前に保管したものは残し、置き換え可能なものは最新に、削除を依頼したものは外す。
 * relays を渡せばそのリレーから（リストを変える直前に、外すリレーも含めて読むため）。
 */
export async function collect(relays: string[] = eventRelays()): Promise<{ added: number; total: number; answered: string[] }> {
  const me = state.me
  if (!me) throw new Error('no key')
  await loadArchive()
  const label = `リレー ${relays.length}件から集めています`
  setBusy({ kind: 'collect', text: label })
  try {
    const { found, stopped } = await queryEachPaged(
      relays,
      { authors: [me] },
      { pages: COLLECT_PAGES, onProgress: (n) => setBusy({ kind: 'collect', text: `${label}（${n.toLocaleString('ja-JP')}件）` }) },
    )
    if (state.me !== me) return { added: 0, total: 0, answered: [] }
    const answered = new Set<string>()
    for (const f of found.values()) for (const r of f.relays) answered.add(r)
    const before = new Set(archive.events.map((e) => e.id))
    const merged = selectForBackup([...archive.events, ...[...found.values()].map((f) => f.event)], me)
    const added = merged.filter((e) => !before.has(e.id)).length
    const collectedAt = Math.floor(Date.now() / 1000)
    // 見つかったリレーは、前に見つかったものと合わせる（今回つながらなかったリレーで消さない）
    const seen = new Map(archive.seen)
    for (const [id, f] of found) seen.set(id, [...new Set([...(seen.get(id) ?? []), ...f.relays])])
    await replaceVault(me, merged, { collectedAt, asked: relays, answered: [...answered], stopped }, seen)
    askPersist()
    archive.events = merged
    archive.collectedAt = collectedAt
    archive.asked = relays
    archive.answered = [...answered]
    archive.stopped = stopped
    archive.seen = seen
    share()
    return { added, total: merged.length, answered: [...answered] }
  } finally {
    setBusy(null)
  }
}

/**
 * 保管したイベントを、リレーへ送り直す（署名はそのまま、新しい署名はしない）。
 * 送る前に署名を確かめ直し、作者が自分でないもの・保護されたもの（NIP-70）は送らない。
 */
export async function sendTo(urls: string[]): Promise<BroadcastResult[]> {
  const me = state.me
  if (!me) throw new Error('no key')
  await loadArchive()
  const events = selectForBroadcast(archive.events.filter((e) => e.pubkey === me && verifyEvent(e)))
  const out: BroadcastResult[] = []
  try {
    for (const [i, url] of urls.entries()) {
      const label = urls.length > 1 ? `（${i + 1}/${urls.length}）` : ''
      setBusy({ kind: 'send', text: `${url.replace(/^wss:\/\//, '')} に送っています${label} 0/${events.length}` })
      const r = await broadcast(url, events, (done, total) => {
        archive.busy = { kind: 'send', text: `${url.replace(/^wss:\/\//, '')} に送っています${label} ${done}/${total}` }
        if (done === total || done % 25 === 0) notify()
      })
      out.push(r)
      archive.results = [r, ...archive.results.filter((x) => x.url !== url)]
    }
    return out
  } finally {
    setBusy(null)
  }
}

/** 結果の1行（foundation.voice）：「1,180件を受け取りました。20件は受け取られませんでした（rate-limited 12・blocked 8）」 */
export function resultText(r: BroadcastResult): string {
  if (r.unreachable) return 'つながりませんでした。'
  const n = (x: number) => x.toLocaleString('ja-JP')
  const parts = [`${n(r.ok)}件を受け取りました。`]
  if (r.failed) {
    const why = Object.entries(r.reasons)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${n(v)}`)
      .join('・')
    parts.push(`${n(r.failed)}件は受け取られませんでした（${why}）。`)
  }
  return parts.join('')
}

/** 一覧が全件そろっているか：リレーから終わりまで読んだか、バックアップで終わりまで集めたか（pattern.events）。 */
export function listsComplete(): boolean {
  return state.eventsDone || (!!archive.collectedAt && !archive.stopped.length)
}
