import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { doubleShift, press, selectText, triggerResize } from '../test/setup'
import './index'

const wordPageTop = 50
const wordHeight = 8
const result = { sentences: [{ trans: 'tình cờ', orig: 'serendipity' }], src: 'en' }

let respond

function scrollTo(y) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
}

beforeEach(() => {
  document.body.innerHTML = '<p id="word">serendipity</p>'
  scrollTo(0)

  // the word sits at a fixed page position, so its viewport rect moves with scrolling
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(10, wordPageTop - window.scrollY, 80, wordHeight),
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, 200, 100),
  )
  chrome.runtime.sendMessage.mockImplementation((message, callback) => {
    respond = (response) => act(() => callback(response))
  })
})

afterEach(() => {
  press('Escape')
  vi.restoreAllMocks()
})

it('opens the popup just below the selected word', () => {
  selectText(document.getElementById('word'))
  doubleShift()

  const popup = document.querySelector('.dicto-container')
  expect(popup.style.top).toBe(`${wordPageTop + wordHeight + 8}px`)
})

it('keeps the popup under the word when it resizes after scrolling', () => {
  selectText(document.getElementById('word'))
  doubleShift()
  const popup = document.querySelector('.dicto-container')

  scrollTo(60)
  respond({ success: true, result })
  triggerResize()

  expect(popup.style.top).toBe(`${wordPageTop + wordHeight + 8}px`)
})

it('keeps the popup clear of the scrollbar near the right edge', () => {
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(950, wordPageTop, 80, wordHeight),
  )
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1009)
  Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })

  selectText(document.getElementById('word'))
  doubleShift()

  const popup = document.querySelector('.dicto-container')
  expect(popup.style.left).toBe(`${1009 - 200 - 8}px`)
})
