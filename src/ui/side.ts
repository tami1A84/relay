// パソコンの、行き先の列（foundation.desktop）。並びと言葉とアイコンは、ホームのカードと同じ（pattern.home）。

import { h } from '../lib/dom'
import { icon } from '../lib/icons'

const PLACES: { href: string; title: string; icon: string; screens: string[] }[] = [
  { href: '#/', title: 'ホーム', icon: 'home', screens: ['home'] },
  { href: '#/profile', title: 'プロフィール', icon: 'person', screens: ['profile'] },
  { href: '#/relays', title: 'リレー', icon: 'arrows', screens: ['relays', 'list'] },
  { href: '#/photos', title: '写真', icon: 'photo', screens: ['photos'] },
  { href: '#/notes', title: '投稿', icon: 'note', screens: ['notes'] },
  // バックアップの内訳から開く一覧も、ここの中
  { href: '#/backup', title: 'バックアップ', icon: 'archive', screens: ['backup', 'events'] },
]

export function sideNav() {
  const links = PLACES.map((place) => h('a', { class: 'side-item', href: place.href }, icon(place.icon), h('span', {}, place.title)))
  const el = h('nav', { class: 'side glass', 'aria-label': '行き先' }, links)
  el.addEventListener('click', (e) => {
    const link = (e.target as Element).closest('a')
    if (!link || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
    // 行き先から行き先へは、置き換える（戻ると、いつもホームに戻る。nav.ts）
    e.preventDefault()
    location.replace(link.getAttribute('href')!)
  })
  /** いまの画面に印を付ける。 */
  const mark = (screen: string) =>
    PLACES.forEach((place, i) => {
      if (place.screens.includes(screen)) links[i]!.setAttribute('aria-current', 'page')
      else links[i]!.removeAttribute('aria-current')
    })
  return { el, mark }
}
