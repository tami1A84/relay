// ホームとほかの画面（リレー、写真、投稿、プロフィール、お気に入り、ブロック）のあいだの行き来（foundation.motion）。
// ホームから開いた画面の「戻る」は、履歴を1つ戻る（新しい履歴を積まない）。
// リンクやホーム画面から直接開いたときは、ホームに置き換える（Safari の戻るでアプリの外に出ず、行き来がループしないように）。
// ホームに戻ったら、離れたときのスクロール位置に、描き直した直後に（1コマ遅れずに）戻す。

export interface NavState {
  /** ホームからこのアプリの中で開いた画面か */
  fromHome: boolean
  /** ホームを離れたときのスクロール位置（戻ったときに戻す） */
  homeScroll: number | null
}

export const nav: NavState = { fromHome: false, homeScroll: null }

/** 画面が変わったときに、描き直す前に呼ぶ。first は起動して最初の描画。scrollY は離れる画面のスクロール位置。 */
export function noteRoute(prev: string | null, next: string, scrollY: number, first: boolean, state: NavState = nav) {
  if (next === 'home') {
    state.fromHome = false
    return
  }
  if (prev === 'home' && !first) {
    state.fromHome = true
    state.homeScroll = scrollY
  }
}

/** 画面が変わったあとのスクロール位置。ホームに戻ったときだけ、離れたときの位置。ほかは先頭。 */
export function scrollFor(prev: string | null, next: string, state: NavState = nav): number {
  if (next !== 'home') return 0
  const y = prev !== null && prev !== 'home' ? (state.homeScroll ?? 0) : 0
  state.homeScroll = null
  return y
}

/** 「戻る」。ホームから開いたときは履歴を1つ戻り、そうでなければホームに置き換える。 */
export function goHome(win: Window = window, state: NavState = nav) {
  if (state.fromHome && win.history.length > 1) win.history.back()
  else win.location.replace('#/')
}
