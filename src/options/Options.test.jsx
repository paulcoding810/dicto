import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { doubleShift, press, readStorage, resetStorage, selectText } from '../test/setup'
import Options from './Options'

const entry = (text, timestamp) => ({ text, translation: { trans: text }, timestamp })
const result = { sentences: [{ trans: 'tình cờ', orig: 'serendipity' }], src: 'en' }

let root

async function renderOptions() {
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<Options />))
}

const tutorialShown = () => document.body.textContent.includes('Welcome to Dicto')
const historyTexts = () => readStorage('history').map((item) => item.text)

async function click(element) {
  await act(async () => element.click())
}

beforeEach(() => {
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
  await renderOptions()

  press('Escape')

  expect(tutorialShown()).toBe(false)
  expect(readStorage('tutorialSeen')).toBe(true)
})

it('closes only the translation popup when Esc is pressed over the tutorial', async () => {
  resetStorage({ history: [] })
  await renderOptions()

  selectText(document.querySelector('strong'))
  doubleShift()
  expect(document.querySelector('.dicto-container')).not.toBeNull()

  press('Escape')

  expect(document.querySelector('.dicto-container')).toBeNull()
  expect(tutorialShown()).toBe(true)
  expect(readStorage('tutorialSeen')).toBeUndefined()
})

it('keeps words saved after the page loaded when deleting and undoing', async () => {
  resetStorage({ tutorialSeen: true, history: [entry('apple', 2), entry('banana', 1)] })
  await renderOptions()

  // the background saves a new word while the page stays open
  await act(() =>
    chrome.storage.local.set({ history: [entry('serendipity', 3), ...readStorage('history')] }),
  )

  await click(document.querySelector('[aria-label="Delete apple"]'))
  expect(historyTexts()).toEqual(['serendipity', 'banana'])

  await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo'))
  expect(historyTexts()).toEqual(['serendipity', 'apple', 'banana'])
})
