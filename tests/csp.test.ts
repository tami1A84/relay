import { describe, expect, it } from 'vitest'
// 型のない node:fs は使わない（Vercel のビルドの tsc には @types/node がない）。Vite の ?raw で読む
import html from '../index.html?raw'
import raw from '../vercel.json?raw'

type Rule = { source: string; headers: { key: string; value: string }[] }
const rules = JSON.parse(raw).headers as Rule[]
const csp = (rule: Rule | undefined): Record<string, string[]> =>
  Object.fromEntries(
    (rule?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '').split(';').map((d) => {
      const [name = '', ...values] = d.trim().split(/\s+/)
      return [name, values]
    }),
  )

describe('CSP', () => {
  it('スクリプトは自分のものだけ。リレー・写真・送り先・選んだファイルは、いままでどおり使える', () => {
    const page = csp(rules[0])
    expect(page['script-src']).toEqual(["'self'"])
    expect(page['frame-ancestors']).toEqual(["'none'"])
    expect(page['connect-src']).toEqual(expect.arrayContaining(['wss:', 'https:']))
    expect(page['img-src']).toEqual(expect.arrayContaining(['https:', 'blob:', 'data:']))
  })

  it('index.html に、その場に書いたスクリプトがない（CSP で動かなくなるため）', () => {
    for (const tag of html.match(/<script[^>]*>/g) ?? []) expect(tag).toContain(' src=')
    expect(html).not.toMatch(/\son[a-z]+="/)
  })

  it('手元のリレー（ws://localhost）にもつなげる（format.ts の relayUrl が受け付けるもの）', () => {
    expect(csp(rules[0])['connect-src']).toEqual(expect.arrayContaining(['ws://localhost:*', 'ws://127.0.0.1:*']))
  })
})
