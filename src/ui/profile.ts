// プロフィールの編集（pattern.profile, flow.profile）。保存は「保存」を押したときだけ。
// 編集できるのは名前など8項目。ほかの項目とタグは、元の kind:0 のまま残す。

import { button, h } from '../lib/dom'
import { displayName, PROFILE_FIELDS, profileFieldError, profileFields, shortNpub, type ProfileKey } from '../lib/format'
import { ConflictError, saveProfile, state } from '../lib/store'
import { avatar, errorSheet, toast, topbar } from './common'
import { isUserCancel } from './signin'

interface Draft {
  baseId: string | null
  values: Record<ProfileKey, string>
}

let draft: Draft | null = null

function draftNow(): { d: Draft; original: Record<ProfileKey, string> } {
  const base = state.profileEvent
  const original = profileFields(base?.content ?? '')
  if (!draft || (draft.baseId !== (base?.id ?? null) && !changed(draft.values, draftOriginal ?? original))) {
    draft = { baseId: base?.id ?? null, values: { ...original } }
    draftOriginal = original
  }
  return { d: draft, original: draftOriginal ?? original }
}
let draftOriginal: Record<ProfileKey, string> | null = null

const changed = (a: Record<ProfileKey, string>, b: Record<ProfileKey, string>) =>
  PROFILE_FIELDS.some((f) => a[f.key].trim() !== b[f.key].trim())

export function profileScreen(rerender: () => void): HTMLElement {
  const me = state.me!
  const { d, original } = draftNow()
  const startedFrom = state.profileEvent

  const save = button({ class: 'pill primary-pill', disabled: !changed(d.values, original) }, '保存')
  const errors = new Map<ProfileKey, HTMLElement>()

  const fields = PROFILE_FIELDS.map((f) => {
    const id = `profile-${f.key}`
    const common = {
      id,
      class: 'field',
      autocapitalize: f.type === 'text' || f.type === 'textarea' ? null : 'off',
      autocorrect: f.type === 'text' || f.type === 'textarea' ? null : 'off',
      spellcheck: f.type === 'textarea' ? 'true' : 'false',
      maxlength: f.max,
      'data-key': f.key,
    }
    const input =
      f.type === 'textarea'
        ? h('textarea', { ...common, rows: 4 })
        : h('input', {
            ...common,
            type: f.type,
            inputmode: f.type === 'url' ? 'url' : f.type === 'email' ? 'email' : null,
            placeholder: f.type === 'url' ? 'https://' : f.type === 'email' ? 'name@example.com' : null,
          })
    input.value = d.values[f.key]
    const err = h('p', { class: 'field-error', role: 'alert' })
    errors.set(f.key, err)
    input.addEventListener('input', () => {
      d.values[f.key] = input.value
      err.textContent = ''
      save.disabled = !changed(d.values, original)
    })
    return h(
      'div',
      { class: 'profile-field' },
      h('label', { for: id, class: 'field-label' }, f.label),
      input,
      err,
    )
  })

  save.addEventListener('click', async () => {
    let bad = false
    for (const f of PROFILE_FIELDS) {
      const msg = profileFieldError(f.key, d.values[f.key])
      errors.get(f.key)!.textContent = msg ?? ''
      if (msg) bad = true
    }
    if (bad) return
    save.disabled = true
    save.textContent = '保存中'
    // 変えた項目だけを渡す（ほかは元のまま残る）
    const edited: Record<string, string> = {}
    for (const f of PROFILE_FIELDS) if (d.values[f.key].trim() !== original[f.key].trim()) edited[f.key] = d.values[f.key]
    try {
      const n = await saveProfile(edited, startedFrom)
      if (!n) return errorSheet('保存できませんでした。もう一度お試しください。')
      draft = null
      draftOriginal = null
      toast('保存しました')
    } catch (e) {
      if (e instanceof ConflictError) {
        draft = null
        draftOriginal = null
        errorSheet('ほかのアプリで更新されています。読み込み直しました。')
      } else if (!isUserCancel(e)) errorSheet('保存できませんでした。もう一度お試しください。')
    } finally {
      rerender()
    }
  })

  return h(
    'div',
    { class: 'screen editor profile-editor' },
    topbar({ back: true, title: 'プロフィール', right: save }),
    h(
      'main',
      { class: 'editor-main' },
      h(
        'div',
        { class: 'profile-head' },
        avatar('hero'),
        h('p', { class: 'profile-name' }, displayName(me, state.profile)),
        h('p', { class: 'profile-id mono' }, shortNpub(me)),
      ),
      h('div', { class: 'group profile-form' }, fields),
    ),
  )
}

export function clearProfileDraft() {
  draft = null
  draftOriginal = null
}
