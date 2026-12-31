import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { newCard } from '../utils/srs'
import { doubleShift, press, readStorage, resetStorage, selectText } from '../test/setup'
import App from './App'

const day = 864e5
const entry = (text, timestamp, srs = newCard(Date.now() - 1)) => ({
  text,
  translation: { trans: `${text}-vi`, orig: text },
  timestamp,
  srs,
})
const result = { sentences: [{ trans: 'tình cờ', orig: 'serendipity' }], src: 'en' }

let root

async function renderApp() {
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<App />))
}

const text = () => document.body.textContent
const tutorialShown = () => text().includes('Welcome to Dicto')
const historyTexts = () => readStorage('history').map((item) => item.text)
const button = (label) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label)

async function click(element) {
  await act(async () => element.click())
}

async function key(name) {
  await act(async () => press(name))
}

beforeEach(() => {
  location.hash = ''
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 50, 80, 8))
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({ success: true, result }),
  )
})

afterEach(() => {
  press('Escape')
  act(() => root.unmount())
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

it('closes the tutorial with Esc when no popup is open', async () => {
  resetStorage({ history: [] })
  await renderApp()

  await key('Escape')

  expect(tutorialShown()).toBe(false)
  expect(readStorage('tutorialSeen')).toBe(true)
})

it('closes only the translation popup when Esc is pressed over the tutorial', async () => {
  resetStorage({ history: [] })
  await renderApp()

  selectText(document.querySelector('strong'))
  doubleShift()
  expect(document.querySelector('.dicto-container')).not.toBeNull()

  await key('Escape')

  expect(document.querySelector('.dicto-container')).toBeNull()
  expect(tutorialShown()).toBe(true)
  expect(readStorage('tutorialSeen')).toBeUndefined()
})

it('opens on Words when nothing is due and on Review when something is', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('later', 1, newCard(Date.now() + day))] })
  await renderApp()
  expect(document.querySelector('nav [aria-current="page"]').textContent).toMatch(/^Words/)
  act(() => root.unmount())

  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()
  expect(document.querySelector('nav [aria-current="page"]').textContent).toMatch(/^Review/)
})

it('keeps words saved after the page loaded when deleting and undoing', async () => {
  resetStorage({
    tutorialSeen: true,
    history: [
      entry('apple', 2, newCard(Date.now() + day)),
      entry('banana', 1, newCard(Date.now() + day)),
    ],
  })
  await renderApp()

  // the background saves a new word while the page stays open
  await act(() =>
    chrome.storage.local.set({ history: [entry('serendipity', 3), ...readStorage('history')] }),
  )

  await click(document.querySelector('[aria-label="Delete apple"]'))
  expect(historyTexts()).toEqual(['serendipity', 'banana'])

  await click(button('Undo'))
  expect(historyTexts()).toEqual(['serendipity', 'apple', 'banana'])
})

it('reviews due words with the keyboard and schedules them', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 2), entry('banana', 1)] })
  await renderApp()

  expect(text()).toContain('2 left')
  expect(text()).toContain('apple')

  await key(' ')
  expect(text()).toContain('apple-vi')

  await key('3')
  const apple = readStorage('history').find((item) => item.text === 'apple')
  expect(apple.srs).toMatchObject({ reps: 1, interval: 1 })
  expect(text()).toContain('1 left')
  expect(text()).toContain('banana')

  await click(button('Show answer'))
  await click(
    [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Again')),
  )
  expect(readStorage('history').find((item) => item.text === 'banana').srs.interval).toBe(0)
  expect(text()).toContain('All caught up')
  expect(text()).toContain('Next review in 10m')
})

it('respects the daily limit of new words', async () => {
  resetStorage({
    tutorialSeen: true,
    newPerDay: 1,
    history: [entry('apple', 2), entry('banana', 1)],
  })
  await renderApp()

  expect(text()).toContain('1 left')
})

it('lets a new user pick their language in the tutorial', async () => {
  resetStorage({ history: [], targetLanguage: 'de' })
  await renderApp()

  const picker = document.querySelector('[role="dialog"] select')
  expect(picker.value).toBe('de')

  await act(async () => {
    picker.value = 'ja'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(readStorage('targetLanguage')).toBe('ja')
})

it('skips imported words already saved with different capitals', async () => {
  const { importHistory } = await import('./storage')
  resetStorage({ history: [entry('berlin', 1)] })
  await importHistory([entry('Berlin', 2), entry('Paris', 3)], 20)

  expect(historyTexts()).toEqual(['berlin', 'Paris'])
})

const card = (word) => readStorage('history').find((item) => item.text === word).srs

it('rates Good with Space or Enter once the answer is showing', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 2), entry('banana', 1)] })
  await renderApp()

  await key(' ')
  await key(' ')
  expect(card('apple')).toMatchObject({ reps: 1, interval: 1 })

  await key('Enter')
  await key('Enter')
  expect(card('banana')).toMatchObject({ reps: 1, interval: 1 })
})

it('does not rate when Space is held down', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()

  await key(' ')
  await act(async () => press(' ', { repeat: true }))
  expect(card('apple').reps).toBe(0)
  expect(text()).toContain('Easy')
})

it('undoes the last rating with Z and shows the card again', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 2), entry('banana', 1)] })
  await renderApp()
  const before = card('apple')

  await key(' ')
  await key('1')
  expect(card('apple').lapses + card('apple').reps + card('apple').interval).toBe(0)
  expect(card('apple').last).not.toBeNull()

  await key('z')
  expect(card('apple')).toEqual(before)
  expect(document.querySelector('article h2').textContent).toBe('apple')
  expect(text()).toContain('2 left')
})

it('undoes from the caught-up screen with the Undo link', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()
  const before = card('apple')

  await key(' ')
  await key('4')
  expect(text()).toContain('All caught up')

  await click(button('Undo'))
  expect(card('apple')).toEqual(before)
  expect(document.querySelector('article h2').textContent).toBe('apple')
})

const spoken = () =>
  chrome.runtime.sendMessage.mock.calls
    .filter(([message]) => message.type === 'tts')
    .map(([message]) => message.text)

it('plays the word with R, but not with Ctrl+R', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()

  await act(async () => press('r', { ctrlKey: true }))
  expect(spoken()).toEqual([])

  await act(async () => press('r'))
  await key(' ')
  await act(async () => press('R'))
  expect(spoken()).toEqual(['apple', 'apple'])
  expect(card('apple').reps).toBe(0)
  expect(text()).toContain('R to listen')
})

it('speaks each new card automatically only when auto-speak is on', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  resetStorage({ tutorialSeen: true, history: [entry('apple', 2), entry('banana', 1)] })
  await renderApp()
  expect(spoken()).toEqual([])
  act(() => root.unmount())

  resetStorage({
    tutorialSeen: true,
    autoSpeak: true,
    history: [entry('apple', 2), entry('banana', 1)],
  })
  await renderApp()
  expect(spoken()).toEqual(['apple'])

  await key(' ')
  expect(spoken()).toEqual(['apple'])
  await key('3')
  expect(spoken()).toEqual(['apple', 'banana'])
})

it('turns auto-speak on from Settings', async () => {
  location.hash = '#settings'
  resetStorage({ tutorialSeen: true, history: [] })
  await renderApp()

  const toggle = document.querySelector('[aria-label="Speak words automatically"]')
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  await click(toggle)
  expect(readStorage('autoSpeak')).toBe(true)
  expect(toggle.getAttribute('aria-checked')).toBe('true')
})

it('removes a card during review and brings it back with Undo', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 2), entry('banana', 1)] })
  await renderApp()

  await click(document.querySelector('[aria-label="Remove apple"]'))
  expect(historyTexts()).toEqual(['banana'])
  expect(document.querySelector('article h2').textContent).toBe('banana')
  expect(text()).toContain('1 left')
  expect(text()).not.toContain('done')

  await key('z')
  expect(historyTexts()).toEqual(['apple', 'banana'])
  expect(document.querySelector('article h2').textContent).toBe('apple')
  expect(text()).toContain('2 left')
})

it('always shows the delete button in Words, not only on hover', async () => {
  location.hash = '#words'
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()

  const remove = document.querySelector('[aria-label="Delete apple"]')
  expect(remove.className).not.toMatch(/(^|\s)opacity-0(\s|$)/)
})

it('keeps whichever copy of a shared word was reviewed more recently', async () => {
  const { importHistory } = await import('./storage')
  const reviewed = (last, reps) => ({ ...newCard(Date.now() + day), last, reps, interval: reps })
  resetStorage({
    history: [
      entry('harbour', 2, reviewed(Date.now() - 5 * day, 5)),
      entry('resilient', 1, reviewed(Date.now() - day, 3)),
    ],
  })

  const counts = await importHistory(
    [
      { ...entry('Harbour', 9, reviewed(Date.now() - day, 2)), translation: { trans: 'other' } },
      entry('resilient', 8, reviewed(Date.now() - 9 * day, 7)),
      entry('ubiquitous', 7),
    ],
    20,
  )

  expect(counts).toMatchObject({ added: 1, updated: 1, unchanged: 1 })
  expect(card('harbour').reps).toBe(2)
  expect(readStorage('history')[0].translation.trans).toBe('harbour-vi')
  expect(card('resilient').reps).toBe(3)
  expect(historyTexts()).toEqual(['harbour', 'resilient', 'ubiquitous'])
})

it('counts a word once when an import file has it in several cases', async () => {
  const { importHistory } = await import('./storage')
  resetStorage({ history: [] })
  const counts = await importHistory([entry('Haus', 3), entry('haus', 2), entry('HAUS', 1)], 20)
  expect(counts).toMatchObject({ added: 1, updated: 0, unchanged: 0 })
  expect(historyTexts()).toEqual(['Haus'])
})

async function pickFile(items) {
  const input = document.querySelector('input[type="file"]')
  const json = JSON.stringify(items)
  const file = new File([json], 'words.json')
  // jsdom's File lacks text(), which every real browser has
  file.text = async () => json
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  await vi.waitFor(() => {
    if (!button('My own words')) throw new Error('no import choice yet')
  })
}

const toastText = () =>
  vi.waitFor(() => {
    const status = document.querySelector('[role="status"]')
    if (!status) throw new Error('no toast yet')
    return status.textContent
  })

it('reports new, updated and unchanged words after an import', async () => {
  location.hash = '#words'
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()

  await pickFile([entry('apple', 1), entry('pear', 2)])
  await click(button('My own words'))
  expect(await toastText()).toContain('1 new · 0 updated · 1 unchanged')
})

it('imports a plain word list in the language the reader confirms', async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({ success: true, queued: 2 }),
  )
  location.hash = '#words'
  const german = { ...entry('Katze', 1), translation: { trans: 'mèo', orig: 'Katze', src: 'de' } }
  resetStorage({ tutorialSeen: true, history: [german] })
  await renderApp()
  const input = document.querySelector('input[type="file"]')
  const content = 'Haus\nBaum,tree\n'
  const file = new File([content], 'list.txt')
  file.text = async () => content
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))

  expect(text()).toContain('Import 2 words from “list.txt”')
  const language = document.querySelector('select[aria-label="Language of the list"]')
  // the language most saved words are in, when the list alone doesn't show it
  await vi.waitFor(() => expect(language.value).toBe('de'))
  await click(button('Import words'))
  expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
    {
      type: 'queueWords',
      words: [{ text: 'Haus' }, { text: 'Baum', meaning: 'tree' }],
      source: 'de',
    },
    expect.any(Function),
  )
  expect(await toastText()).toContain('Looking up 2 words')
})

it('says when an import file has nothing Dicto can use, without an Undo', async () => {
  location.hash = '#words'
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()
  const input = document.querySelector('input[type="file"]')
  const content = JSON.stringify([{ note: 'not a word' }, { text: '' }])
  const file = new File([content], 'words.json')
  file.text = async () => content
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  expect(button('My own words')).toBeUndefined()
  expect(await toastText()).toContain('found no words to import')
  expect(button('Undo')).toBeUndefined()
})

it("imports someone else's list as new words without touching my progress", async () => {
  location.hash = '#words'
  const mine = { ...later(), last: Date.now() - 2 * day, interval: 30, reps: 6 }
  const theirs = { ...later(), last: Date.now() - day, interval: 0, lapses: 4 }
  const months = {
    ...newCard(Date.now() + 90 * day),
    last: Date.now() - day,
    interval: 60,
    reps: 7,
  }
  resetStorage({ tutorialSeen: true, history: [entry('bank', 1, mine)] })
  await renderApp()

  await pickFile([entry('bank', 2, theirs), entry('harbour', 3, months), entry('tide', 4, months)])
  await click(button('New words to learn'))

  expect(card('bank')).toEqual(mine)
  for (const word of ['harbour', 'tide']) {
    expect(card(word)).toMatchObject({ reps: 0, interval: 0, last: null })
    expect(card(word).due).toBeLessThanOrEqual(Date.now())
  }
  expect(await toastText()).toContain('Added 2 new words · 1 already in your list')
})

it('undoes an import, keeping words saved since', async () => {
  location.hash = '#words'
  const mine = { ...later(), last: Date.now() - 2 * day, interval: 30, reps: 6 }
  const newer = { ...later(), last: Date.now() - day, interval: 2, reps: 1 }
  resetStorage({ tutorialSeen: true, history: [entry('bank', 1, mine)] })
  await renderApp()

  await pickFile([entry('bank', 2, newer), entry('harbour', 3)])
  await click(button('My own words'))
  expect(card('bank')).toEqual(newer)
  await toastText()

  // a word saved from a page after the import must survive the undo
  await act(() =>
    chrome.storage.local.set({ history: [entry('compass', 9), ...readStorage('history')] }),
  )
  await click(button('Undo'))
  expect(card('bank')).toEqual(mine)
  expect(historyTexts().sort()).toEqual(['bank', 'compass'])
})

// faded text such as opacity-40 drops below readable contrast; hover and disabled fades are fine
const fadedElements = () =>
  [...document.querySelectorAll('[class]')].filter((el) =>
    el
      .getAttribute('class')
      .split(/\s+/)
      .some((name) => /^opacity-\d+$/.test(name)),
  )

it('draws no permanently faded text in Words or Review', async () => {
  location.hash = '#words'
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()
  expect(fadedElements().map((el) => el.outerHTML.slice(0, 80))).toEqual([])

  await click(document.querySelector('nav button:not([aria-current])'))
  await key(' ')
  expect(fadedElements().map((el) => el.outerHTML.slice(0, 80))).toEqual([])
})

const later = () => newCard(Date.now() + day)

async function openWords(history) {
  location.hash = '#words'
  resetStorage({ tutorialSeen: true, history })
  await renderApp()
}

it('deletes several selected words at once and undoes them together', async () => {
  await openWords([
    entry('apple', 3, later()),
    entry('banana', 2, later()),
    entry('cherry', 1, later()),
  ])

  await click(document.querySelector('[aria-label="Select apple"]'))
  await click(document.querySelector('[aria-label="Select cherry"]'))
  await click(button('Delete 2'))
  expect(historyTexts()).toEqual(['banana'])
  expect(text()).toContain('Deleted 2 words')

  await click(button('Undo'))
  expect(historyTexts()).toEqual(['apple', 'banana', 'cherry'])
})

it('asks before deleting more than 20 selected words', async () => {
  await openWords(Array.from({ length: 25 }, (_, i) => entry(`word${i}`, i, later())))
  await click(document.querySelector('[aria-label="Select all shown words"]'))
  await click(button('Delete 25'))
  expect(historyTexts()).toHaveLength(25)
  expect(text()).toContain('Delete 25 words?')

  await click(button('Cancel'))
  expect(text()).not.toContain('Delete 25 words?')
  await click(button('Delete 25'))
  await click(button('Delete 25 words'))
  expect(historyTexts()).toHaveLength(0)
})

it('keeps the Undo message while the pointer is on it or it has focus', async () => {
  await openWords([entry('apple', 2, later()), entry('banana', 1, later())])
  vi.useFakeTimers()
  await click(document.querySelector('[aria-label="Delete apple"]'))
  const toast = document.querySelector('[role="status"]')
  await act(async () =>
    toast.dispatchEvent(
      new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }),
    ),
  )
  await act(async () => vi.advanceTimersByTime(20000))
  expect(text()).toContain('Undo')

  await act(async () =>
    toast.dispatchEvent(
      new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
    ),
  )
  await act(async () => vi.advanceTimersByTime(6000))
  expect(text()).not.toContain('Undo')
  vi.useRealTimers()
})

it('selects only the words currently shown', async () => {
  const learned = { ...later(), last: Date.now() - day, interval: 30, reps: 5 }
  await openWords([entry('apple', 2, learned), entry('banana', 1, later())])

  await click(
    [...document.querySelectorAll('[aria-pressed]')].find((t) =>
      t.textContent.startsWith('Mature'),
    ),
  )
  await click(document.querySelector('[aria-label="Select all shown words"]'))
  await click(button('Delete 1'))
  expect(historyTexts()).toEqual(['banana'])
})

it('undoes every delete made while the message is showing', async () => {
  await openWords([
    entry('apple', 3, later()),
    entry('banana', 2, later()),
    entry('cherry', 1, later()),
  ])

  await click(document.querySelector('[aria-label="Delete apple"]'))
  await click(document.querySelector('[aria-label="Delete banana"]'))
  expect(historyTexts()).toEqual(['cherry'])

  await click(button('Undo'))
  expect(historyTexts()).toEqual(['apple', 'banana', 'cherry'])
})

const inLanguage = (text, timestamp, src) => {
  const item = entry(text, timestamp, later())
  return { ...item, translation: { ...item.translation, src } }
}
const shownWords = () =>
  [...document.querySelectorAll('[aria-label^="Select "]')]
    .map((box) => box.getAttribute('aria-label').replace('Select ', ''))
    .filter((name) => name !== 'all shown words')

it('filters words by the language they are in', async () => {
  await openWords([
    inLanguage('bonjour', 3, 'fr'),
    inLanguage('hola', 2, 'es'),
    inLanguage('merci', 1, 'fr'),
  ])

  const picker = document.querySelector('[aria-label="Language"]')
  expect([...picker.options].map((o) => o.textContent)).toEqual([
    'All languages',
    'French (2)',
    'Spanish (1)',
  ])

  await act(async () => {
    picker.value = 'fr'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(shownWords()).toEqual(['bonjour', 'merci'])
})

it('hides the language filter when every word is in one language', async () => {
  await openWords([inLanguage('bonjour', 2, 'fr'), inLanguage('merci', 1, 'fr')])
  expect(document.querySelector('[aria-label="Language"]')).toBeNull()
})

it('shows reviews done today and the streak, and keeps them after a reload', async () => {
  const yesterday = new Date(Date.now() - day)
  const dateKey = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  resetStorage({
    tutorialSeen: true,
    reviewLog: { [dateKey(yesterday)]: 4 },
    history: [entry('apple', 3), entry('banana', 2), entry('cherry', 1)],
  })
  await renderApp()

  await key(' ')
  await key('3')
  await key(' ')
  await key('3')
  expect(text()).toContain('2 today')
  expect(text()).toContain('2-day streak')

  await key('z')
  expect(text()).toContain('1 today')

  act(() => root.unmount())
  await renderApp()
  expect(text()).toContain('1 today')
})

it('goes back to all languages when the filtered language is emptied', async () => {
  await openWords([
    inLanguage('hello', 5, 'en'),
    inLanguage('world', 4, 'en'),
    inLanguage('bonjour', 3, 'fr'),
    inLanguage('merci', 2, 'fr'),
    inLanguage('neko', 1, 'ja'),
  ])
  const picker = () => document.querySelector('[aria-label="Language"]')
  await act(async () => {
    picker().value = 'ja'
    picker().dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(shownWords()).toEqual(['neko'])

  await click(document.querySelector('[aria-label="Delete neko"]'))
  expect(picker().value).toBe('all')
  expect(shownWords()).toEqual(['hello', 'world', 'bonjour', 'merci'])
})

it('takes an undone rating off the day it was made, even after midnight', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()
  const ratedOn = Date.now()

  await key(' ')
  await key('3')
  const [day1] = Object.keys(readStorage('reviewLog'))
  expect(readStorage('reviewLog')[day1]).toBe(1)

  vi.spyOn(Date, 'now').mockReturnValue(ratedOn + day)
  await key('z')
  expect(readStorage('reviewLog')[day1]).toBe(0)
})

async function openSettings(items = {}) {
  location.hash = '#settings'
  resetStorage({ tutorialSeen: true, history: [], ...items })
  await renderApp()
}

async function chooseEngine(name) {
  await click([...document.querySelectorAll('[role="radio"]')].find((b) => b.textContent === name))
}

async function typeKey(value) {
  const input = document.querySelector('[aria-label="DeepL API key"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('turns on DeepL after the key is checked and access is granted', async () => {
  chrome.permissions = {
    request: vi.fn(async () => true),
    remove: vi.fn(async () => true),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url) =>
        new Response(
          JSON.stringify(
            String(url).endsWith('/v2/usage')
              ? { character_count: 1200, character_limit: 500000 }
              : [{ language: 'DE' }, { language: 'VI' }],
          ),
        ),
    ),
  )
  await openSettings({ targetLanguage: 'vi' })

  await chooseEngine('DeepL')
  await typeKey('key:fx')
  await click(button('Save key'))

  expect(chrome.permissions.request).toHaveBeenCalledWith({
    origins: ['https://api-free.deepl.com/*', 'https://api.deepl.com/*'],
  })
  expect(readStorage('translationEngine')).toBe('deepl')
  expect(readStorage('deeplKey')).toBe('key:fx')
  expect(readStorage('deeplTargets')).toEqual(['DE', 'VI'])
  expect(text()).toContain('1,200 of 500,000 characters used this month')

  await chooseEngine('Google')
  expect(readStorage('translationEngine')).toBe('google')
  vi.unstubAllGlobals()
  delete chrome.permissions
})

it('keeps Google when the DeepL key is rejected', async () => {
  chrome.permissions = { request: vi.fn(async () => true) }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 403 })),
  )
  await openSettings()

  await chooseEngine('DeepL')
  await typeKey('bad')
  await click(button('Save key'))

  expect(text()).toContain('DeepL rejected the key')
  expect(readStorage('translationEngine')).toBeUndefined()
  vi.unstubAllGlobals()
  delete chrome.permissions
})

it('warns when DeepL cannot translate into the chosen language', async () => {
  await openSettings({
    targetLanguage: 'ja',
    translationEngine: 'deepl',
    deeplKey: 'key:fx',
    deeplTargets: ['DE'],
  })
  expect(text()).toContain("DeepL doesn't translate into Japanese")
})

const met = {
  sentence: 'The boats waited in the Apple orchard.',
  title: 'Orchards',
  url: 'https://orchard.example/a',
}

it('shows the sentence a word was met in during review, and its page after the answer', async () => {
  resetStorage({ tutorialSeen: true, history: [{ ...entry('apple', 1), context: met }] })
  await renderApp()

  expect(text()).toContain(met.sentence)
  expect(document.querySelector('article mark').textContent).toBe('Apple')
  expect(document.querySelector('article a[href]')).toBeNull()

  await key(' ')
  const link = document.querySelector('article a[href]')
  expect(link.getAttribute('href')).toBe(met.url)
  expect(link.textContent).toBe('Orchards')
  expect(link.getAttribute('target')).toBe('_blank')
})

it('shows the context in an expanded Words row', async () => {
  await openWords([{ ...entry('apple', 2, later()), context: met }, entry('banana', 1, later())])

  await click(document.querySelector('[aria-expanded]'))
  expect(text()).toContain(met.sentence)
  expect(document.querySelector('li a[href]').getAttribute('href')).toBe(met.url)
})

it('shows no context block for words saved without one', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()
  await key(' ')
  expect(document.querySelector('article mark')).toBeNull()
  expect(document.querySelector('article a[href]')).toBeNull()
})

it('stops at the daily goal with an option to keep going', async () => {
  resetStorage({
    tutorialSeen: true,
    dailyGoal: 2,
    history: [entry('apple', 3), entry('banana', 2), entry('cherry', 1)],
  })
  await renderApp()
  expect(text()).toContain('2 left today · 3 due')

  await key(' ')
  await key('3')
  await key(' ')
  await key('3')
  expect(text()).toContain("Today's goal is done")
  expect(text()).toContain('1 more due')
  expect(document.querySelector('nav button').textContent).toBe('Review')

  await click(button('Keep going'))
  expect(document.querySelector('article h2').textContent).toBe('cherry')
})

it('suggests a daily goal for a large backlog', async () => {
  resetStorage({
    tutorialSeen: true,
    newPerDay: 100,
    history: Array.from({ length: 60 }, (_, i) => entry(`word${i}`, i)),
  })
  await renderApp()
  expect(text()).toContain('Set a daily goal')
  await click(button('Set a daily goal'))
  expect(document.querySelector('[aria-label="Daily review goal"]')).not.toBeNull()
})

it('sets the daily goal in Settings', async () => {
  await openSettings()
  const input = document.querySelector('[aria-label="Daily review goal"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(input, '30')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  expect(readStorage('dailyGoal')).toBe(30)
})

it('lets a number setting be cleared and retyped, saving only a valid value', async () => {
  await openSettings({ newPerDay: 20 })
  const input = document.querySelector('[aria-label="New words per day"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  const type = (value) =>
    act(async () => {
      setValue.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const blur = () =>
    act(async () => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))

  await type('')
  expect(input.value).toBe('')
  await type('1')
  await type('15')
  expect(readStorage('newPerDay')).toBe(20)
  await act(async () =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  )
  expect(readStorage('newPerDay')).toBe(15)

  await type('0')
  await blur()
  expect(readStorage('newPerDay')).toBe(15)
  expect(input.value).toBe('15')
})

it('reviews one language at a time when the list has several', async () => {
  const inLang = (text, timestamp, src) => {
    const item = entry(text, timestamp)
    return { ...item, translation: { ...item.translation, src } }
  }
  resetStorage({
    tutorialSeen: true,
    history: [inLang('Hund', 3, 'de'), inLang('chat', 2, 'fr'), inLang('Katze', 1, 'de')],
  })
  await renderApp()
  expect(text()).toContain('3 left')

  const picker = document.querySelector('[aria-label="Review language"]')
  await act(async () => {
    picker.value = 'fr'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(text()).toContain('1 left')
  expect(document.querySelector('article h2').textContent).toBe('chat')
})

it('offers the other languages once one language is done', async () => {
  const inLang = (text, timestamp, src) => {
    const item = entry(text, timestamp)
    return { ...item, translation: { ...item.translation, src } }
  }
  resetStorage({ tutorialSeen: true, history: [inLang('Hund', 2, 'de'), inLang('chat', 1, 'fr')] })
  await renderApp()
  const picker = document.querySelector('[aria-label="Review language"]')
  await act(async () => {
    picker.value = 'fr'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await key(' ')
  await key('3')
  expect(text()).toContain('All caught up')

  await click(button('Review all languages'))
  expect(document.querySelector('article h2').textContent).toBe('Hund')
})

it('says other languages still have words due once one language is done', async () => {
  const inLang = (text, timestamp, src) => {
    const item = entry(text, timestamp)
    return { ...item, translation: { ...item.translation, src } }
  }
  resetStorage({
    tutorialSeen: true,
    history: [inLang('Hund', 3, 'de'), inLang('chat', 2, 'fr'), inLang('Katze', 1, 'de')],
  })
  await renderApp()
  const picker = document.querySelector('[aria-label="Review language"]')
  await act(async () => {
    picker.value = 'fr'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await key(' ')
  await key('3')

  expect(text()).not.toContain('limit')
  expect(text()).toContain('Words in other languages are still due.')
})

it('can learn more new words today after reaching the limit', async () => {
  resetStorage({
    tutorialSeen: true,
    newPerDay: 1,
    history: [entry('apple', 3), entry('banana', 2), entry('cherry', 1)],
  })
  await renderApp()
  await key(' ')
  await key('3')
  expect(text()).toContain("You've reached today's limit of 1 new word.")

  await click(button('Learn 1 more today'))
  expect(text()).toContain('1 left')
  await key(' ')
  await key('3')
  await click(button('Learn 1 more today'))
  expect(document.querySelector('article h2')).not.toBeNull()
})

it('rotates between the sentences a word was met in', async () => {
  const first = { sentence: 'The apple fell.', title: 'One', url: 'https://one.example/' }
  const second = { sentence: 'An apple a day.', title: 'Two', url: 'https://two.example/' }
  const reviewedOnce = {
    ...newCard(Date.now() - 1),
    last: Date.now() - 3 * day,
    interval: 1,
    reps: 1,
  }
  resetStorage({
    tutorialSeen: true,
    history: [{ ...entry('apple', 1, reviewedOnce), context: second, contexts: [second, first] }],
  })
  await renderApp()
  expect(text()).toContain('The apple fell.')
  expect(text()).not.toContain('An apple a day.')
  act(() => root.unmount())

  location.hash = '#words'
  await renderApp()
  await click(document.querySelector('[aria-expanded]'))
  expect(text()).toContain('The apple fell.')
  expect(text()).toContain('An apple a day.')
})

it('adds a word typed in by hand', async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback(
      message.type === 'translate'
        ? {
            success: true,
            result: { sentences: [{ trans: 'nỗi khao khát xê dịch', orig: 'Fernweh' }], src: 'de' },
            saved: { isNew: true, reviewed: false, due: Date.now() + day },
          }
        : { success: true },
    ),
  )
  await openWords([entry('apple', 1, later())])

  const input = document.querySelector('[aria-label="Add a word"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(input, '  Fernweh ')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('Add'))

  expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
    { type: 'translate', text: 'Fernweh', shouldSave: true, context: null },
    expect.any(Function),
  )
  expect(await toastText()).toContain('Added “Fernweh” · nỗi khao khát xê dịch')
  expect(input.value).toBe('')

  await click(button('Undo'))
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'unsave', text: 'Fernweh' },
    expect.any(Function),
  )
})

it("keeps a word that couldn't be saved in the box", async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({ success: true, result: { sentences: [{ trans: 'x', orig: 'long' }] }, saved: null }),
  )
  await openWords([entry('apple', 1, later())])

  const input = document.querySelector('[aria-label="Add a word"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(input, 'a long passage')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('Add'))

  expect(await toastText()).toContain("Couldn't add “a long passage”")
  expect(await toastText()).not.toContain('already in your words')
  expect(input.value).toBe('a long passage')
})

it('shows the meaning a reader chose in Words and on the review answer', async () => {
  const bank = { ...entry('bank', 1), meaning: 'bờ sông' }
  await openWords([bank])
  expect(text()).toContain('bờ sông')
  expect(text()).not.toContain('bank-vi')

  act(() => root.unmount())
  location.hash = ''
  resetStorage({ tutorialSeen: true, history: [bank] })
  await renderApp()
  await key(' ')
  expect(document.querySelector('p.text-accent').textContent).toBe('bờ sông')
})

it('lets the reader type their own meaning for a word, or clear it', async () => {
  await openWords([entry('bank', 1, later())])
  await click(document.querySelector('[aria-expanded]'))
  const input = () => document.querySelector('[aria-label="Your meaning"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  const type = (value) =>
    act(async () => {
      setValue.call(input(), value)
      input().dispatchEvent(new Event('input', { bubbles: true }))
    })

  await type('  bờ sông ')
  await click(button('Save meaning'))
  expect(readStorage('history')[0].meaning).toBe('bờ sông')
  expect(document.querySelector('[aria-expanded]').textContent).toContain('bờ sông')
  expect(input().value).toBe('bờ sông')

  await type('')
  await click(button('Save meaning'))
  expect(readStorage('history')[0]).not.toHaveProperty('meaning')
})

it('lists the keyboard shortcuts in Settings, with the one the browser assigned', async () => {
  chrome.commands = {
    getAll: vi.fn(async () => [{ name: '_execute_action', shortcut: '⌃⇧D' }]),
  }
  await openSettings()
  expect(text()).toContain('Translate without saving')
  expect(text()).toContain('Translate with Dicto')
  await vi.waitFor(() => expect(text()).toContain('⌃⇧D'))

  act(() => root.unmount())
  chrome.commands.getAll = vi.fn(async () => [{ name: '_execute_action', shortcut: '' }])
  await openSettings()
  await vi.waitFor(() => expect(text()).toContain('Not set'))

  // Firefox reports the Mac Control key by its manifest name
  act(() => root.unmount())
  chrome.commands.getAll = vi.fn(async () => [
    { name: '_execute_action', shortcut: 'MacCtrl+Shift+D' },
  ])
  await openSettings()
  await vi.waitFor(() => expect(text()).toContain('Ctrl+Shift+D'))
  expect(text()).not.toContain('MacCtrl')
  delete chrome.commands
})

it('marks word rows as expandable with an arrow that turns when open', async () => {
  await openWords([entry('apple', 1, later())])
  const row = document.querySelector('[aria-expanded]')
  const arrow = () => row.querySelector('[data-chevron]')
  expect(arrow()).not.toBeNull()
  expect(arrow().getAttribute('class')).not.toContain('rotate-90')
  await click(row)
  expect(arrow().getAttribute('class')).toContain('rotate-90')
})

it('leaves Space and Enter to a focused button instead of revealing or rating the card', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 2), entry('banana', 1)] })
  await renderApp()
  const keyOn = (element, name) =>
    act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
      element.focus()
      element.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
    })
  const tab = [...document.querySelectorAll('nav button')].find((b) =>
    b.textContent.startsWith('Words'),
  )
  await keyOn(tab, 'Enter')
  await keyOn(tab, ' ')
  const again = () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Again'))
  expect(again()).toBeUndefined()

  await key(' ')
  await keyOn(again(), 'Enter')
  expect(readStorage('history').every((item) => item.srs.reps === 0)).toBe(true)

  // a tab that only kept focus after a click still lets Space show the answer
  const review = [...document.querySelectorAll('nav button')].find((b) =>
    b.textContent.startsWith('Review'),
  )
  await act(async () => {
    review.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    review.focus()
  })
  await key('3')
  await act(async () =>
    review.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })),
  )
  await act(async () =>
    review.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })),
  )
  expect(readStorage('history').filter((item) => item.srs.reps === 1)).toHaveLength(2)
})

it('offers to start the words saved today instead of a bare "All caught up"', async () => {
  resetStorage({
    tutorialSeen: true,
    history: [
      entry('apple', 2, newCard(Date.now() + day / 2)),
      entry('pear', 1, newCard(Date.now() + day / 2)),
    ],
  })
  location.hash = '#review'
  await renderApp()
  expect(text()).toContain('2 new words are waiting for their first review, in 12h.')

  await click(button('Start now'))
  expect(document.querySelector('article h2').textContent).toBe('apple')
  expect(readStorage('history').every((item) => item.srs.due <= Date.now())).toBe(true)
})

it('finds words searched without accents or tone marks', async () => {
  await openWords([
    { ...entry('road', 2, later()), translation: { trans: 'đường', orig: 'road' } },
    { ...entry('café', 1, later()), translation: { trans: 'quán cà phê', orig: 'café' } },
  ])
  const search = document.querySelector('input[type="search"], input[placeholder^="Search"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  const type = (value) =>
    act(async () => {
      setValue.call(search, value)
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const rows = () => [...document.querySelectorAll('[aria-expanded]')].map((row) => row.textContent)

  await type('duong')
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toContain('road')
  await type('cafe')
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toContain('café')
})

it('opens the tutorial as a real dialog: focused, modal, scrollable and keeping Tab inside', async () => {
  resetStorage({ history: [] })
  await renderApp()
  const dialog = document.querySelector('[role="dialog"]')
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  expect(document.activeElement).toBe(dialog)
  expect(dialog.parentElement.className).toContain('overflow-y-auto')
  const lastControl = [...dialog.querySelectorAll('button, select')].at(-1)
  await act(async () =>
    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
    ),
  )
  expect(document.activeElement).toBe(lastControl)

  // Tab from the last control wraps to the first, and Shift+Tab back
  const controls = [...dialog.querySelectorAll('button, select')]
  controls.at(-1).focus()
  await act(async () =>
    controls.at(-1).dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })),
  )
  expect(document.activeElement).toBe(controls[0])
  await act(async () =>
    controls[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
    ),
  )
  expect(document.activeElement).toBe(controls.at(-1))
})

it('offers to add a searched word that is not in the list, or to clear the search', async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({
      success: true,
      result: { sentences: [{ trans: 'nỗi khao khát xê dịch', orig: 'Fernweh' }], src: 'de' },
      saved: { isNew: true, reviewed: false, due: Date.now() + day },
    }),
  )
  await openWords([entry('apple', 1, later())])
  const search = document.querySelector('input[placeholder^="Search"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(search, 'Fernweh')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(text()).toContain('No words match.')

  await click(button('Add “Fernweh”'))
  expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
    { type: 'translate', text: 'Fernweh', shouldSave: true, context: null },
    expect.any(Function),
  )

  await click(button('Clear search'))
  expect(search.value).toBe('')
  expect(text()).toContain('apple')
})

it('shows each rating key as a separate key chip, not as part of the interval', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()
  await key(' ')
  const again = [...document.querySelectorAll('button')].find((b) =>
    b.textContent.startsWith('Again'),
  )
  expect(again.getAttribute('aria-keyshortcuts')).toBe('1')
  const chip = again.querySelector('kbd')
  expect(chip.getAttribute('aria-hidden')).toBe('true')
  expect(chip.className).toContain('border')
  expect(chip.parentElement).toBe(again)
})

it('marks the current page in the header and the chosen filter as pressed, without fake tabs', async () => {
  await openWords([entry('apple', 1, later())])
  expect(document.querySelector('[role="tab"], [role="tablist"]')).toBeNull()
  expect(document.querySelector('nav [aria-current="page"]').textContent).toMatch(/^Words/)
  const pressed = [...document.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent)
  expect(pressed).toEqual(['All 1'])
  // nothing forgotten yet, so that filter stays out of the way
  expect(text()).not.toContain('Often forgotten')
})

it('shows a long word list 100 rows at a time', async () => {
  await openWords(Array.from({ length: 250 }, (_, i) => entry(`word${i}`, i, later())))
  const rows = () => document.querySelectorAll('[aria-expanded]').length
  expect(rows()).toBe(100)
  await click(button('Show 100 more (150 left)'))
  expect(rows()).toBe(200)
  await click(button('Show 50 more (50 left)'))
  expect(rows()).toBe(250)
  expect(button('Show 50 more (50 left)')).toBeUndefined()
})

it('says a typed word came back untranslated instead of claiming it was added', async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({
      success: true,
      result: { sentences: [{ trans: 'chat', orig: 'chat' }], src: 'en' },
      saved: null,
      untranslated: true,
    }),
  )
  await openWords([entry('apple', 1, later())])
  const input = document.querySelector('[aria-label="Add a word"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(input, 'chat')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('Add'))
  expect(text()).toContain('“chat” came back untranslated, so it wasn’t added')
  expect(input.value).toBe('chat')
})

it("fixes a saved word's language from Words, keeping its progress", async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) => callback({ success: true }))
  const gift = {
    ...entry('Gift', 1, later()),
    translation: { trans: 'quà', orig: 'Gift', src: 'en' },
  }
  await openWords([gift])
  await click(document.querySelector('[aria-expanded]'))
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
})

it('lists the words forgotten again and again, most forgotten first', async () => {
  const forgotten = (lapses) => ({ ...later(), last: Date.now() - day, reps: 1, lapses })
  await openWords([
    entry('apple', 3, forgotten(5)),
    entry('banana', 2, forgotten(1)),
    entry('cherry', 1, forgotten(3)),
  ])
  const filter = [...document.querySelectorAll('[aria-pressed]')].find((b) =>
    b.textContent.startsWith('Often forgotten'),
  )
  expect(filter.textContent).toBe('Often forgotten 2')
  await click(filter)
  const rows = [...document.querySelectorAll('[aria-expanded]')].map((row) => row.textContent)
  expect(rows).toHaveLength(2)
  expect(rows[0]).toContain('apple')
  expect(rows[0]).toContain('Forgotten 5×')
  expect(rows[1]).toContain('cherry')
})

it('explains pinning Dicto while its icon is hidden in the browser menu', async () => {
  chrome.action = { getUserSettings: vi.fn(async () => ({ isOnToolbar: false })) }
  resetStorage({ history: [] })
  await renderApp()
  expect(text()).toContain(
    'Words and phrases you look up are saved; whole sentences are only translated.',
  )
  await vi.waitFor(() => expect(text()).toContain('Pin Dicto to your toolbar'))

  act(() => root.unmount())
  chrome.action.getUserSettings = vi.fn(async () => ({ isOnToolbar: true }))
  location.hash = '#review'
  resetStorage({ tutorialSeen: true, history: [entry('apple', 1)] })
  await renderApp()
  await act(async () => {})
  expect(text()).not.toContain('Pin Dicto')
  delete chrome.action
})

it('reminds a reader with many words to back them up, until they export or snooze it', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:words')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const words = Array.from({ length: 60 }, (_, i) => entry(`word${i}`, i, later()))
  location.hash = '#words'
  resetStorage({ tutorialSeen: true, history: words })
  await renderApp()
  expect(text()).toContain('60 words live only in this browser')

  await click(button('Back up now'))
  expect(readStorage('lastBackup')).toBeGreaterThan(Date.now() - 1000)
  expect(text()).not.toContain('live only in this browser')

  // an old backup brings the reminder back; Later puts it off for a month
  act(() => root.unmount())
  resetStorage({ tutorialSeen: true, history: words, lastBackup: Date.now() - 40 * day })
  await renderApp()
  await click(button('Later'))
  expect(readStorage('backupSnoozed')).toBeGreaterThan(Date.now() - 1000)
  expect(text()).not.toContain('live only in this browser')

  act(() => root.unmount())
  resetStorage({ tutorialSeen: true, history: words.slice(0, 10) })
  await renderApp()
  expect(text()).not.toContain('live only in this browser')
})

it('shows in Settings that DeepL stopped working', async () => {
  await openSettings({
    translationEngine: 'deepl',
    deeplKey: 'key:fx',
    deeplTargets: ['VI'],
    deeplFailure: { code: 'deeplQuota', at: Date.now() - 2 * 60 * 60e3 },
  })
  expect(text()).toContain('DeepL stopped working 2h ago: The monthly DeepL quota is used up')
})

it('looks a typed word up in the language most saved words are in', async () => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({
      success: true,
      result: { sentences: [{ trans: 'đứa trẻ', orig: 'Kind' }], src: 'de' },
      saved: { isNew: true, due: Date.now() + day },
    }),
  )
  const german = (text, i) => ({
    ...entry(text, i, later()),
    translation: { trans: 't', orig: text, src: 'de' },
  })
  await openWords([german('Hund', 1), german('Katze', 2), entry('apple', 3, later())])
  const input = document.querySelector('[aria-label="Add a word"]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(input, 'Kind')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('Add'))
  expect(chrome.runtime.sendMessage.mock.calls.at(-1)[0]).toMatchObject({
    type: 'translate',
    text: 'Kind',
    pageLanguage: 'de',
  })
})

it('shows right-to-left translations and sentences in their own direction in Words', async () => {
  const school = {
    ...entry('school', 1, later()),
    translation: { trans: 'مدرسة، مكان للتعليم', orig: 'school', src: 'en' },
    contexts: [{ sentence: 'المدرسة قريبة من البيت', title: 'خبر', url: 'https://example.com/' }],
  }
  await openWords([school])
  const row = document.querySelector('[aria-expanded]')
  expect([...row.querySelectorAll('[dir="auto"]')].map((el) => el.textContent)).toContain(
    'مدرسة، مكان للتعليم',
  )
  await click(row)
  expect(
    document.querySelector('blockquote[dir="auto"], q[dir="auto"], [dir="auto"] q'),
  ).not.toBeNull()
})

it('shows words still waiting to be looked up and those that came back untranslated', async () => {
  location.hash = '#words'
  resetStorage({
    tutorialSeen: true,
    history: [entry('apple', 1, later())],
    pendingLookups: [
      { text: 'Haus', context: null },
      { text: 'Baum', context: null },
    ],
    skippedLookups: ['Pizza', 'Taxi'],
  })
  await renderApp()
  expect(text()).toContain('Waiting to be looked up (2): Haus, Baum')
  expect(text()).toContain('Came back untranslated, so not added: Pizza, Taxi')

  await click(button('Cancel'))
  expect(readStorage('pendingLookups')).toEqual([])
  expect(text()).not.toContain('Waiting to be looked up')
  await click(button('Dismiss'))
  expect(readStorage('skippedLookups')).toEqual([])
  expect(text()).not.toContain('Came back untranslated')
})

it("offers to learn more instead of Start now once today's new words are used up", async () => {
  const learnedToday = {
    ...newCard(Date.now() + 3 * day),
    last: Date.now() - 60e3,
    introduced: Date.now() - 60e3,
    reps: 1,
    interval: 3,
  }
  location.hash = '#review'
  resetStorage({
    tutorialSeen: true,
    newPerDay: 1,
    history: [entry('alpha', 2, learnedToday), entry('beta', 1, newCard(Date.now() + day / 2))],
  })
  await renderApp()
  expect(text()).toContain("You've reached today's limit of 1 new word.")
  expect(button('Start now')).toBeUndefined()

  await click(button('Learn 1 more today'))
  expect(document.querySelector('article h2').textContent).toBe('beta')
})

it('lists languages in the browser language in Settings', async () => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE')
  await openSettings({ targetLanguage: 'de' })
  const select = document.querySelector('[aria-label="Translate to"]')
  expect(select.selectedOptions[0].textContent).toBe('Deutsch')
})
