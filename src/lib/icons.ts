// 線のアイコン（foundation.icons）。記号は自前で描く。色は currentColor。

const PATHS: Record<string, string> = {
  arrows: 'M8 19V5M4.5 8.5 8 5l3.5 3.5M16 5v14M12.5 15.5 16 19l3.5-3.5',
  bubble: 'M4 11.5c0-4 3.6-7 8-7s8 3 8 7-3.6 7-8 7c-1 0-2-.1-2.9-.4L5 19.5l1.2-3.6C4.8 14.7 4 13.2 4 11.5Z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.3 15.3 20 20',
  mic: 'M12 4a3 3 0 0 0-3 3v4.5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3ZM6 11.5a6 6 0 0 0 12 0M12 17.5v3',
  photo: 'M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-9ZM4.5 16l4.5-4.5 3.5 3.5 2-2 5 4.5M15.5 9.5h.01',
  note: 'M6 4.5h8.5L18 8v11.5H6v-15ZM14 4.5V8.5h4M8.5 12h7M8.5 15.5h5',
  back: 'M15 5 8 12l7 7',
  chevron: 'm9.5 6 6 6-6 6',
  minus: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8 12h8',
  plus: 'M12 5v14M5 12h14',
  reload: 'M19 12a7 7 0 1 1-2.05-4.95M19 4.5V8h-3.5',
  check: 'm5.5 12.5 4 4 9-9',
  close: 'M6 6l12 12M18 6 6 18',
  copy: 'M9 9h10v10H9V9ZM5 15V5h10',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  home: 'M4.5 11 12 4.5 19.5 11M6.5 9.5v10h11v-10',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5',
  archive: 'M4 5.5h16v4H4v-4ZM5.5 9.5v9h13v-9M10 13h4',
}

export function icon(name: keyof typeof PATHS | string, extraClass = ''): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', `icon ${extraClass}`.trim())
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const path = document.createElementNS(NS, 'path')
  path.setAttribute('d', PATHS[name] ?? '')
  svg.append(path)
  return svg
}
