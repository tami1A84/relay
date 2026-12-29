// 検索の欄のマイク（src/lib/dictate.ts）：iPhone だけに出し、話した言葉を欄に入れるだけ。黙ったら終わり、次はキーボードに任せる。
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1'
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

class FakeRecognizer extends EventTarget {
  static made: FakeRecognizer[] = []
  calls: string[] = []
  lang = ''
  constructor() {
    super()
    FakeRecognizer.made.push(this)
  }
  start() {
    this.calls.push('start')
  }
  stop() {
    this.calls.push('stop')
  }
  abort() {
    this.calls.push('abort')
  }
  say(...words: string[]) {
    this.dispatchEvent(Object.assign(new Event('result'), { results: words.map((transcript) => [{ transcript }]) }))
  }
  fail(error: string) {
    this.dispatchEvent(Object.assign(new Event('error'), { error }))
  }
}

class FakeElement extends EventTarget {
  attrs: Record<string, string> = {}
  isConnected = true
  value = ''
  placeholder = '検索'
  focused = 0
  setAttribute(name: string, value: string) {
    this.attrs[name] = value
  }
  blur() {}
  focus() {
    this.focused += 1
    this.dispatchEvent(new Event('focus'))
  }
}

let part: typeof import('../src/lib/dictate')
let page: EventTarget & { hidden: boolean }
const agent = (userAgent: string) => vi.stubGlobal('navigator', { userAgent })
const last = () => FakeRecognizer.made.at(-1)!
// 時刻も少しずつ進める
function pass(ms: number) {
  for (let left = ms; left > 0; left -= 250) vi.advanceTimersByTime(Math.min(left, 250))
}
type Field = ReturnType<typeof field>
const listening = (f: Field) => f.button.attrs['aria-pressed'] === 'true'

function field(key = 'list', value = '') {
  const input = Object.assign(new FakeElement(), { value })
  const button = new FakeElement()
  const typed: string[] = []
  input.addEventListener('input', () => typed.push(input.value))
  part.dictate(input as unknown as HTMLInputElement, button as unknown as HTMLButtonElement, key)
  return { input, button, typed, tap: () => button.dispatchEvent(new Event('click')) }
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  FakeRecognizer.made = []
  page = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', { webkitSpeechRecognition: FakeRecognizer })
  agent(IPHONE)
  part = await import('../src/lib/dictate')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('マイクを出すのは、聞き取りのある iPhone だけ', () => {
  expect(part.canDictate()).toEqual(true)
  agent(LINUX)
  expect(part.canDictate()).toEqual(false)
  agent(IPHONE)
  vi.stubGlobal('window', {})
  expect(part.canDictate()).toEqual(false)
})

it('話した言葉を欄に入れて絞り込み、とだえたら終わる。終わりの句点は付けない', () => {
  const f = field()
  f.tap()
  expect(last().lang).toEqual('ja-JP')
  expect([listening(f), f.input.placeholder]).toEqual([true, '聞いています'])
  last().dispatchEvent(new Event('start'))
  last().say('打ち')
  last().say('打ち合わせ。')
  expect(f.typed).toEqual(['打ち', '打ち合わせ'])
  pass(1500)
  expect(last().calls).toEqual(['start'])
  pass(1000)
  expect(last().calls).toEqual(['start', 'stop'])
  last().say('打ち合わせ', 'の予定')
  last().dispatchEvent(new Event('end'))
  expect([f.input.value, listening(f), f.input.placeholder]).toEqual(['打ち合わせの予定', false, '検索'])
  // 終わったあとは、何が届いても変えない。ブラウザが終えたものを、もう一度やめさせない
  last().say('別の言葉')
  pass(10_000)
  expect(f.input.value).toEqual('打ち合わせの予定')
  expect(last().calls).toEqual(['start', 'stop'])
})

it('許可を待っているあいだは、時間切れにしない', () => {
  const f = field()
  f.tap()
  pass(60_000)
  expect([listening(f), last().calls]).toEqual([true, ['start']])
})

it('黙ったら前の言葉に戻して知らせる。1回目はもう一度聞き、2回目からは欄を開く', () => {
  const f = field('list', '会議')
  const silence = () => {
    last().dispatchEvent(new Event('audiostart'))
    pass(9500) // 終わりの知らせも来ない
  }
  f.tap()
  expect(f.input.value).toEqual('')
  silence()
  expect([listening(f), f.input.value, f.input.placeholder]).toEqual([false, '会議', '聞き取れません'])
  expect(f.button.attrs['aria-label']).toEqual('音声入力（聞き取れません）')
  pass(4000)
  expect([f.input.placeholder, f.button.attrs['aria-label']]).toEqual(['検索', '音声入力'])
  f.tap()
  expect(FakeRecognizer.made.length).toEqual(2)
  silence()
  f.tap()
  expect([FakeRecognizer.made.length, f.input.focused]).toEqual([2, 1])
  expect(f.typed).toEqual([])
})

it('マイクが許可されなければ、次からは欄を開く', () => {
  const f = field()
  f.tap()
  last().fail('not-allowed')
  last().dispatchEvent(new Event('end'))
  expect(f.input.placeholder).toEqual('使えません')
  f.tap()
  expect([FakeRecognizer.made.length, f.input.focused]).toEqual([1, 1])
})

it('聞いているあいだに画面が組み直されたら、同じ名前の新しい欄が続きを受け取る', () => {
  const old = field('contacts')
  old.tap()
  last().say('山田')
  old.input.isConnected = false
  const fresh = field('contacts')
  expect([fresh.input.value, listening(fresh)]).toEqual(['山田', true])
  pass(500)
  last().say('山田太郎')
  expect([fresh.typed, old.typed]).toEqual([['山田太郎'], ['山田']])
  expect(listening(field('list:x'))).toEqual(false)
})

it('画面やアプリを離れる、欄を押す、話す前にもう一度押すと、何も言わずにやめる', () => {
  const quits: ((f: Field) => void)[] = [
    (f) => {
      f.input.isConnected = false
      pass(250)
    },
    () => {
      page.hidden = true
      page.dispatchEvent(new Event('visibilitychange'))
    },
    (f) => f.input.focus(),
    (f) => f.tap(),
  ]
  for (const quit of quits) {
    const f = field('list', '会議')
    f.tap()
    quit(f)
    expect([last().calls, listening(f), f.input.value, f.input.placeholder]).toEqual([['start', 'abort'], false, '会議', '検索'])
  }
  expect(FakeRecognizer.made.length).toEqual(quits.length)
})

it('話したあとにもう一度押すと、最後の言葉を待ってから終わる', () => {
  const f = field()
  f.tap()
  last().say('写真')
  f.tap()
  expect([last().calls, listening(f)]).toEqual([['start', 'stop'], true])
  pass(2000)
  expect([last().calls, listening(f), f.input.value]).toEqual([['start', 'stop', 'abort'], false, '写真'])
})
