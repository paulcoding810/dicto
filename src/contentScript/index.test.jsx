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

function sentText() {
  return chrome.runtime.sendMessage.mock.calls.at(-1)?.[0]?.text
}

function selectInField(html, start, end) {
  document.body.innerHTML = html
  const field = document.body.firstElementChild
  field.focus()
  field.setSelectionRange(start, end)
  return field
}

it('translates a word selected inside a textarea', () => {
  selectInField('<textarea>Ein grosser Hund bellt</textarea>', 12, 16)
  doubleShift()

  expect(sentText()).toBe('Hund')
  expect(document.querySelector('.dicto-container')).not.toBeNull()
})

it('translates a word selected inside a text input', () => {
  selectInField('<input type="text" value="ephemeral beauty">', 0, 9)
  doubleShift()

  expect(sentText()).toBe('ephemeral')
})

it('translates a word selected inside editable text', () => {
  document.body.innerHTML = '<div contenteditable="true"><p id="word">serendipity</p></div>'
  selectText(document.getElementById('word'))
  doubleShift()

  expect(sentText()).toBe('serendipity')
})

it('never sends a password field to be translated', () => {
  document.body.innerHTML = '<input type="password" value="hunter2">'
  const field = document.body.firstElementChild
  field.focus()
  field.select()
  doubleShift()

  expect(chrome.runtime.sendMessage).not.toHaveBeenCalled()
  expect(document.querySelector('.dicto-container')).toBeNull()
})

it('falls back to the page selection when a focused field has nothing selected', () => {
  document.body.innerHTML = '<textarea>draft</textarea><p id="word">serendipity</p>'
  document.querySelector('textarea').focus()
  selectText(document.getElementById('word'))
  doubleShift()

  expect(sentText()).toBe('serendipity')
})

it('keeps the capitals of a proper noun', () => {
  document.body.innerHTML = '<p>We flew to <span id="word">Berlin</span> today.</p>'
  selectText(document.getElementById('word'))
  doubleShift()

  expect(sentText()).toBe('Berlin')
})

it('leaves out a comma selected along with the word', () => {
  document.body.innerHTML = '<p>Boats in the <span id="word">harbour,</span> waited.</p>'
  selectText(document.getElementById('word'))
  doubleShift()

  expect(sentText()).toBe('harbour')
})

const popupText = () => document.querySelector('.dicto-container')?.shadowRoot.textContent ?? ''

it('explains a failed lookup and retries it', () => {
  selectText(document.getElementById('word'))
  doubleShift()
  const first = chrome.runtime.sendMessage.mock.calls.at(-1)[0]

  respond({ success: false, reason: 'offline' })
  expect(popupText()).toContain("You're offline")

  const retry = [
    ...document.querySelector('.dicto-container').shadowRoot.querySelectorAll('button'),
  ].find((button) => button.textContent === 'Retry')
  act(() => retry.click())
  expect(chrome.runtime.sendMessage).toHaveBeenCalledTimes(2)
  expect(chrome.runtime.sendMessage.mock.calls.at(-1)[0]).toEqual(first)
  expect(popupText()).toContain('Translating')

  respond({ success: true, result })
  expect(popupText()).toContain('tình cờ')
})

it('says when Google is limiting requests', () => {
  selectText(document.getElementById('word'))
  doubleShift()
  respond({ success: false, reason: 'rate-limited' })
  expect(popupText()).toContain('Google is limiting requests')
})
