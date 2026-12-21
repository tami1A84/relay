// 初回の画面（flow.signin）。「パスキーで始める」と「既存のキーではじめる」。
// NIP-07 の拡張機能があるときだけ「拡張機能でサインイン」を足す。

import { decode } from 'nostr-tools/nip19'
import type { NostrKeyInfo } from 'nosskey-sdk'
import { button, h, replaceChildren } from '../lib/dom'
import { shortNpub } from '../lib/format'
import {
  deriveFromPasskey,
  extensionAvailable,
  finishImport,
  importSecretKey,
  isKeyInfo,
  loginWithExistingPasskey,
  passkeyHostAllowed,
  passkeysUsable,
  signInWithExtension,
  startWithNewPasskey,
  useKeyInfo,
} from '../lib/keys'
import { openSheet, type Sheet } from './common'

type Done = (pubkey: string) => void

export function isUserCancel(e: unknown): boolean {
  const name = (e as { name?: string })?.name
  return name === 'NotAllowedError' || name === 'AbortError'
}

async function guard(): Promise<string | null> {
  if (!passkeyHostAllowed()) return 'この場所ではパスキーを作れません。'
  if (!(await passkeysUsable())) return 'この端末ではパスキーを使えません。'
  return null
}

export function signinScreen(onDone: Done) {
  document.body.dataset.screen = 'signin'
  const error = h('p', { class: 'sheet-error', role: 'alert' })
  const start = button({ class: 'primary' }, 'パスキーで始める')
  start.addEventListener('click', async () => {
    error.textContent = ''
    const g = await guard()
    if (g) return void (error.textContent = g)
    start.disabled = true
    try {
      onDone(await startWithNewPasskey())
    } catch (e) {
      if (!isUserCancel(e)) error.textContent = '始められませんでした。もう一度お試しください。'
    } finally {
      start.disabled = false
    }
  })
  const existing = button({ class: 'text-button', onclick: () => existingSheet(onDone) }, '既存のキーではじめる')
  const ext = extensionAvailable()
    ? button(
        {
          class: 'text-button',
          onclick: async () => {
            error.textContent = ''
            try {
              onDone(await signInWithExtension())
            } catch {
              error.textContent = '拡張機能からNostr IDを受け取れませんでした。'
            }
          },
        },
        '拡張機能でサインイン',
      )
    : null

  replaceChildren(
    document.getElementById('app')!,
    h(
      'main',
      { class: 'signin' },
      h(
        'div',
        { class: 'signin-hero' },
        h('img', { src: '/icons/icon-512.png', alt: '', width: 160, height: 160 }),
        h('h1', {}, 'リレー'),
      ),
      h('div', { class: 'signin-actions glass' }, error, start, existing, ext),
    ),
  )
}

/** 「既存のキーではじめる」：すでにあるパスキー、または秘密鍵の取り込み（nsec の貼り付けはここだけ）。 */
function existingSheet(onDone: Done) {
  const s = openSheet({ title: '既存のキーではじめる' })
  const error = h('p', { class: 'sheet-error', role: 'alert' })

  const login = button({ class: 'primary' }, 'パスキーでサインイン')
  login.addEventListener('click', async () => {
    error.textContent = ''
    const g = await guard()
    if (g) return void (error.textContent = g)
    try {
      const r = await loginWithExistingPasskey()
      if (r.status === 'restored') return finish(s, onDone, r.pubkey)
      if (r.status === 'ambiguous') return chooseAccount(s, r.candidates, onDone)
      unknownPasskey(s, r.credentialId, onDone)
    } catch (e) {
      if (!isUserCancel(e)) error.textContent = 'サインインできませんでした。もう一度お試しください。'
    }
  })

  const nsec = h('input', {
    type: 'password',
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    placeholder: 'nsec1…',
    'aria-label': '秘密鍵',
    class: 'field mono',
  })
  const importButton = button({ class: 'secondary' }, '秘密鍵を取り込む')
  importButton.addEventListener('click', async () => {
    error.textContent = ''
    const bytes = parseSecret(nsec.value)
    if (!bytes) return void (error.textContent = '秘密鍵の形が正しくありません。')
    nsec.value = ''
    const g = await guard()
    if (g) {
      bytes.fill(0)
      return void (error.textContent = g)
    }
    try {
      const info = await importSecretKey(bytes) // wrap モード。bytes はここでゼロにされる
      backupStep(s, info, onDone)
    } catch (e) {
      if (!isUserCancel(e)) error.textContent = '取り込めませんでした。もう一度お試しください。'
    }
  })

  s.body.append(error, login, nsec, importButton)
}

function parseSecret(raw: string): Uint8Array | null {
  const v = raw.trim()
  try {
    if (v.startsWith('nsec1')) {
      const d = decode(v)
      return d.type === 'nsec' ? d.data : null
    }
  } catch {
    return null
  }
  if (/^[0-9a-f]{64}$/i.test(v)) return new Uint8Array(v.match(/../g)!.map((b) => parseInt(b, 16)))
  return null
}

function finish(s: Sheet, onDone: Done, pubkey: string) {
  s.close()
  onDone(pubkey)
}

function chooseAccount(s: Sheet, candidates: NostrKeyInfo[], onDone: Done) {
  replaceChildren(
    s.body,
    candidates.map((c) =>
      button({ class: 'secondary mono', onclick: () => finish(s, onDone, useKeyInfo(c)) }, shortNpub(c.pubkey)),
    ),
  )
}

/** この端末にこのパスキーの鍵の情報がないとき。導出するのは、ユーザーが選んだときだけ。 */
function unknownPasskey(s: Sheet, credentialId: string, onDone: Done) {
  const error = h('p', { class: 'sheet-error', role: 'alert' }, 'この端末には、このパスキーの鍵の情報がありません。')
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true }) as HTMLInputElement
  file.addEventListener('change', async () => {
    const f = file.files?.[0]
    if (!f) return
    try {
      const data = JSON.parse(await f.text())
      const infos: unknown[] = Array.isArray(data) ? data : [data]
      const match = infos.find(
        (x): x is NostrKeyInfo => isKeyInfo(x) && x.credentialId.toLowerCase() === credentialId.toLowerCase(),
      )
      if (!match) throw new Error('no match')
      finish(s, onDone, useKeyInfo(match))
    } catch {
      error.textContent = 'このパスキーのバックアップではありません。'
    }
  })
  replaceChildren(
    s.body,
    error,
    file,
    button({ class: 'primary', onclick: () => file.click() }, 'バックアップのファイルを選ぶ'),
    button(
      {
        class: 'secondary',
        onclick: async () => {
          try {
            finish(s, onDone, await deriveFromPasskey(credentialId))
          } catch (e) {
            if (!isUserCancel(e)) error.textContent = 'サインインできませんでした。もう一度お試しください。'
          }
        },
      },
      'このパスキーの鍵で始める',
    ),
  )
}

/** 取り込みは、バックアップのファイルを保存するまで完了にしない。 */
function backupStep(s: Sheet, info: NostrKeyInfo, onDone: Done) {
  const error = h('p', { class: 'sheet-error', role: 'alert' })
  const save = button({ class: 'primary' }, 'バックアップを保存')
  save.addEventListener('click', async () => {
    error.textContent = ''
    const name = `relay-backup-${shortNpub(info.pubkey).replace('…', '-')}.json`
    const blob = new Blob([JSON.stringify(info, null, 2)], { type: 'application/json' })
    const fileObj = new File([blob], name, { type: 'application/json' })
    try {
      if (navigator.canShare?.({ files: [fileObj] })) {
        await navigator.share({ files: [fileObj] })
      } else {
        const url = URL.createObjectURL(blob)
        h('a', { href: url, download: name }).click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      finish(s, onDone, finishImport(info))
    } catch {
      error.textContent = '保存できませんでした。もう一度お試しください。'
    }
  })
  replaceChildren(s.body, h('p', { class: 'sheet-message' }, 'バックアップのファイルを保存すると完了します。'), error, save)
}
