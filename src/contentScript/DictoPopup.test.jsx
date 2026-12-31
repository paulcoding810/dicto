import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DictoPopup from './DictoPopup'

const translation = { trans: 'tình cờ', orig: 'serendipity', src: 'en' }
const day = 864e5
let root

function render(props) {
  root = createRoot(document.body.appendChild(document.createElement('div')))
  act(() => root.render(<DictoPopup {...translation} translation={translation} {...props} />))
}

// what the reader sees, without the names hidden in the language list
function visibleText() {
  const copy = document.body.cloneNode(true)
  copy.querySelectorAll('select').forEach((select) => select.remove())
  return copy.textContent
}

async function clickButton(label) {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === label)
  await act(async () => button.click())
}

beforeEach(() => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({ success: true, saved: { isNew: true, due: Date.now() + day } }),
  )
})

afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

it('shows the language pair and when a new word will first be reviewed', () => {
  render({ text: 'serendipity', target: 'vi', saved: { isNew: true, due: Date.now() + day } })
  expect(visibleText()).toContain('en ▾ → vi')
  expect(document.body.textContent).toContain('Saved · first review in 1d')
})

it('removes a newly saved word on Undo and can save it again', async () => {
  render({ text: 'serendipity', saved: { isNew: true, due: Date.now() + day } })

  await clickButton('Undo')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'unsave', text: 'serendipity' },
    expect.any(Function),
  )
  expect(document.body.textContent).toContain('Not saved')

  await clickButton('Save')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'save', text: 'serendipity', translation },
    expect.any(Function),
  )
  expect(document.body.textContent).toContain('Saved · first review in')
})

it('does not offer Undo for a word that was already saved', () => {
  render({ text: 'serendipity', saved: { isNew: false, due: Date.now() + 3 * day } })
  expect(document.body.textContent).toContain('In your words · review in 3d')
  expect(document.body.textContent).not.toContain('Undo')
})

it('lets a reviewed word be marked as forgotten, with Undo', async () => {
  const previous = { reps: 6, interval: 60 }
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback(
      message.type === 'forgot'
        ? {
            success: true,
            previous,
            saved: { isNew: false, reviewed: true, forgotten: true, due: Date.now() + 10 * 60e3 },
          }
        : { success: true },
    ),
  )
  render({
    text: 'serendipity',
    saved: { isNew: false, reviewed: true, due: Date.now() + 60 * day },
  })

  await clickButton('Forgot it')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'forgot', text: 'serendipity' },
    expect.any(Function),
  )
  expect(document.body.textContent).toContain('Back in your reviews in 10m')

  await clickButton('Undo')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'setCard', text: 'serendipity', srs: previous },
    expect.any(Function),
  )
  expect(document.body.textContent).toContain('In your words · review in 2mo')
})

it('does not offer Forgot it for a word that has never been reviewed', () => {
  render({ text: 'serendipity', saved: { isNew: false, reviewed: false, due: Date.now() + day } })
  expect(document.body.textContent).not.toContain('Forgot it')
})

it('names DeepL when it made the translation', () => {
  render({ text: 'nuit', target: 'vi', src: 'fr', engine: 'deepl' })
  expect(visibleText()).toContain('fr ▾ → vi · DeepL')
})

it('translates again from a language the reader picks', async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({
      success: true,
      target: 'vi',
      result: { sentences: [{ trans: 'thuốc độc', orig: 'Gift' }], src: 'de' },
    }),
  )
  render({ trans: 'Quà', orig: 'Gift', src: 'en', text: 'Gift', target: 'vi' })
  const picker = document.querySelector('select[aria-label="Language of the word"]')
  expect(picker.value).toBe('en')

  await act(async () => {
    picker.value = 'de'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })

  expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
    { type: 'retranslate', text: 'Gift', source: 'de' },
    expect.any(Function),
  )
  expect(document.body.textContent).toContain('thuốc độc')
  expect(visibleText()).toContain('de ▾ → vi')
})

it('offers no language picker on review cards', () => {
  render({ text: 'serendipity', target: 'vi', variant: 'card' })
  expect(document.querySelector('select')).toBeNull()
})

it("learns the meaning the reader picks from the dictionary, and can go back to Google's", async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) => callback({ success: true }))
  render({
    trans: 'ngân hàng',
    orig: 'bank',
    text: 'bank',
    target: 'vi',
    dict: [{ pos: 'danh từ', terms: ['ngân hàng', 'bờ đất', 'bờ sông'] }],
    saved: { isNew: true, due: Date.now() + day },
  })
  const headline = () => document.querySelector('p.text-accent').textContent

  await clickButton('bờ sông')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'setMeaning', text: 'bank', meaning: 'bờ sông' },
    expect.any(Function),
  )
  expect(headline()).toBe('bờ sông')

  await clickButton('bờ sông')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'setMeaning', text: 'bank', meaning: null },
    expect.any(Function),
  )
  expect(headline()).toBe('ngân hàng')
})

it('saves a skipped word with the meaning picked for it', async () => {
  render({
    trans: 'ngân hàng',
    orig: 'bank',
    text: 'bank',
    dict: [{ pos: 'danh từ', terms: ['bờ sông'] }],
    saved: null,
  })
  await clickButton('bờ sông')
  await clickButton('Save')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'save', text: 'bank', meaning: 'bờ sông' }),
    expect.any(Function),
  )
})

it('shows a chosen meaning first on a card', () => {
  render({ trans: 'ngân hàng', text: 'bank', meaning: 'bờ sông', variant: 'card' })
  expect(document.querySelector('p.text-accent').textContent).toBe('bờ sông')
})

it('shows the meaning already chosen for a word looked up again', () => {
  render({
    trans: 'ngân hàng',
    text: 'bank',
    saved: { isNew: false, due: Date.now() + day, meaning: 'bờ sông' },
  })
  expect(document.querySelector('p.text-accent').textContent).toBe('bờ sông')
})

it('shows a saved meaning that arrives after the loading state', () => {
  render({ loading: true })
  act(() =>
    root.render(
      <DictoPopup
        trans="ngân hàng"
        text="bank"
        saved={{ isNew: false, due: Date.now() + day, meaning: 'bờ sông' }}
      />,
    ),
  )
  expect(document.querySelector('p.text-accent').textContent).toBe('bờ sông')
})

it('drops a chosen meaning that the newly picked language no longer lists', async () => {
  const german = (terms) =>
    chrome.runtime.sendMessage.mockImplementation((message, callback) =>
      callback({
        success: true,
        target: 'vi',
        result: {
          sentences: [{ trans: 'thuốc độc', orig: 'Gift' }],
          dict: [{ pos: 'danh từ', terms }],
          src: 'de',
        },
      }),
    )
  const pickGerman = () =>
    act(async () => {
      const picker = document.querySelector('select')
      picker.value = 'de'
      picker.dispatchEvent(new Event('change', { bubbles: true }))
    })
  const headline = () => document.querySelector('p.text-accent').textContent
  const english = {
    trans: 'quà',
    orig: 'Gift',
    src: 'en',
    text: 'Gift',
    target: 'vi',
    dict: [{ pos: 'danh từ', terms: ['quà', 'năng khiếu'] }],
    saved: null,
  }

  render(english)
  await clickButton('năng khiếu')
  german(['thuốc độc', 'chất độc'])
  await pickGerman()
  expect(headline()).toBe('thuốc độc')
  await clickButton('Save')
  expect(chrome.runtime.sendMessage.mock.calls.at(-1)[0]).not.toHaveProperty('meaning')

  // a meaning chosen in an earlier session goes the same way
  act(() => root.unmount())
  render({ ...english, saved: { isNew: false, due: Date.now() + day, meaning: 'năng khiếu' } })
  await pickGerman()
  expect(headline()).toBe('thuốc độc')

  // one the new language still lists is kept
  act(() => root.unmount())
  render(english)
  await clickButton('năng khiếu')
  german(['thuốc độc', 'năng khiếu'])
  await pickGerman()
  expect(headline()).toBe('năng khiếu')
})

it('names the word on an error and puts its actions on their own row', () => {
  render({
    text: 'harbour',
    error: "You're offline. Check your connection, then retry.",
    onRetry: () => {},
    onTranslateOnDevice: () => {},
  })
  const card = document.querySelector('[role="status"]')
  expect(card.textContent).toContain('harbour')
  const actions = card.querySelector('[data-actions]')
  expect([...actions.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
    'Translate on device',
    'Retry',
  ])
  expect(actions.textContent).not.toContain('offline')
})

it('lets right-to-left words and translations run in their own direction', () => {
  render({
    trans: 'مدرسة',
    orig: 'school',
    text: 'school',
    meaning: undefined,
    dict: [{ pos: 'اسم', terms: ['مدرسة', 'كلية'] }],
  })
  expect(document.querySelector('h3').getAttribute('dir')).toBe('auto')
  expect(document.querySelector('p.text-accent').getAttribute('dir')).toBe('auto')
  expect(document.querySelector('button[aria-pressed]').getAttribute('dir')).toBe('auto')
})
