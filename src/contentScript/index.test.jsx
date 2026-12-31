import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  deliverMessage,
  doubleShift,
  press,
  resetStorage,
  selectText,
  triggerResize,
} from '../test/setup'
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

it('explains a failed lookup and retries it', async () => {
  selectText(document.getElementById('word'))
  doubleShift()
  const first = chrome.runtime.sendMessage.mock.calls.at(-1)[0]

  expect(popupText()).toContain(first.text)
  respond({ success: false, reason: 'offline' })
  await vi.waitFor(() => expect(popupText()).toContain("You're offline"))
  // the failed card still names the word
  expect(popupText()).toContain(first.text)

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

it('says when Google is limiting requests', async () => {
  selectText(document.getElementById('word'))
  doubleShift()
  respond({ success: false, reason: 'rate-limited' })
  await vi.waitFor(() => expect(popupText()).toContain('Google is limiting requests'))
})

it('falls back to translating on the device when Google fails, and saves the word', async () => {
  globalThis.Translator = {
    availability: async () => 'available',
    create: async () => ({ translate: async () => 'xin chào' }),
  }
  chrome.i18n = {
    detectLanguage: async () => ({
      isReliable: true,
      languages: [{ language: 'fr', percentage: 99 }],
    }),
  }
  resetStorage({ targetLanguage: 'vi' })

  selectText(document.getElementById('word'))
  doubleShift()
  respond({ success: false, reason: 'offline' })

  await vi.waitFor(() =>
    expect(chrome.runtime.sendMessage.mock.calls.at(-1)[0]).toMatchObject({
      type: 'save',
      text: 'serendipity',
      translation: { trans: 'xin chào', src: 'fr', onDevice: true },
    }),
  )
  respond({ success: true, saved: { isNew: true, reviewed: false, due: Date.now() + 864e5 } })
  await vi.waitFor(() => expect(popupText()).toContain('xin chào'))
  expect(popupText()).toContain('Translated on this device')
  expect(popupText()).toContain('Saved')

  delete globalThis.Translator
  delete chrome.i18n
})

it('offers to download the on-device translator after Google fails', async () => {
  let ready = false
  globalThis.Translator = {
    availability: async () => (ready ? 'available' : 'downloadable'),
    create: async () => {
      ready = true
      return { translate: async () => 'xin chào' }
    },
  }
  chrome.i18n = {
    detectLanguage: async () => ({
      isReliable: true,
      languages: [{ language: 'fr', percentage: 99 }],
    }),
  }
  resetStorage({ targetLanguage: 'vi' })

  selectText(document.getElementById('word'))
  doubleShift()
  respond({ success: false, reason: 'rate-limited' })
  await vi.waitFor(() => expect(popupText()).toContain('Translate on device'))
  expect(popupText()).toContain('Google is limiting requests')

  const button = [
    ...document.querySelector('.dicto-container').shadowRoot.querySelectorAll('button'),
  ].find((b) => b.textContent === 'Translate on device')
  act(() => button.click())
  await vi.waitFor(() =>
    expect(chrome.runtime.sendMessage.mock.calls.at(-1)[0]).toMatchObject({ type: 'save' }),
  )
  respond({ success: true, saved: { isNew: true, reviewed: false, due: Date.now() + 864e5 } })
  await vi.waitFor(() => expect(popupText()).toContain('xin chào'))

  delete globalThis.Translator
  delete chrome.i18n
})

const lastMessage = () => chrome.runtime.sendMessage.mock.calls.at(-1)[0]

it('sends the sentence and page where the word was met', () => {
  document.title = 'Night harbour'
  document.body.innerHTML =
    '<p>Prices rose. The boats waited in the <span id="word">harbour</span> all night. Old studios fell.</p>'
  selectText(document.getElementById('word'))
  doubleShift()

  expect(lastMessage().context).toEqual({
    sentence: 'The boats waited in the harbour all night.',
    title: 'Night harbour',
    url: `${location.origin}${location.pathname}`,
  })
})

it('takes the sentence from a text field', () => {
  selectInField('<textarea>Short one. Ein grosser Hund bellt laut. End.</textarea>', 23, 27)
  doubleShift()
  expect(lastMessage().text).toBe('Hund')
  expect(lastMessage().context.sentence).toBe('Ein grosser Hund bellt laut.')
})

it("doesn't record context for lookups inside Dicto itself", () => {
  const getURL = chrome.runtime.getURL
  chrome.runtime.getURL = () => `${location.origin}/`
  selectText(document.getElementById('word'))
  doubleShift()
  chrome.runtime.getURL = getURL

  expect(lastMessage().context).toBeNull()
})

it('shows the popup at the selection when the right-click menu asks', async () => {
  selectText(document.getElementById('word'))
  const reply = deliverMessage({ type: 'show', text: 'serendipity' })

  expect(await reply).toEqual({ shown: true })
  expect(lastMessage()).toMatchObject({ type: 'translate', text: 'serendipity', shouldSave: true })
  expect(document.querySelector('.dicto-container')).not.toBeNull()
})

it("shows a sentence's translation without saving it as a word, from either trigger", async () => {
  const sentence = 'Although the government insisted the reforms were necessary, critics disagreed.'
  document.body.innerHTML = `<p id="long">${sentence}</p>`
  selectText(document.getElementById('long'))
  doubleShift()
  expect(lastMessage()).toMatchObject({ text: sentence, shouldSave: false })

  await deliverMessage({ type: 'show', text: sentence })
  expect(lastMessage()).toMatchObject({ text: sentence, shouldSave: false })
})

it('sizes the popup container in pixels, whatever the page root font size', () => {
  selectText(document.getElementById('word'))
  doubleShift()
  expect(document.querySelector('.dicto-container').style.maxWidth).toBe('320px')
})

it('draws the popup above page layers such as modals and sticky headers', () => {
  selectText(document.getElementById('word'))
  doubleShift()
  expect(document.querySelector('.dicto-container').style.zIndex).toBe('2147483647')
})

it('announces the result and takes keyboard focus, then gives it back on Esc', async () => {
  document.body.innerHTML = '<button id="before">Read more</button><p id="word">serendipity</p>'
  document.getElementById('before').focus()
  selectText(document.getElementById('word'))
  doubleShift()
  const host = document.querySelector('.dicto-container')
  expect(host.shadowRoot.querySelector('[aria-live="polite"]')).not.toBeNull()

  respond({ success: true, result })
  await vi.waitFor(() => expect(document.activeElement).toBe(host))
  const dialog = host.shadowRoot.activeElement
  expect(dialog.getAttribute('role')).toBe('dialog')
  expect(dialog.getAttribute('aria-label')).toBe('Dicto: serendipity')

  press('Escape')
  expect(document.activeElement).toBe(document.getElementById('before'))
})

it('leaves focus where the reader moved it while the lookup was running', async () => {
  document.body.innerHTML = '<p id="word">serendipity</p><input id="field" />'
  selectText(document.getElementById('word'))
  doubleShift()
  document.getElementById('field').focus()
  respond({ success: true, result })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(document.activeElement.id).toBe('field')
})

it('leaves focus in a text field the reader is typing in', async () => {
  selectInField('<textarea>Ein grosser Hund bellt</textarea>', 12, 16)
  doubleShift()
  respond({ success: true, result })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(document.activeElement.tagName).toBe('TEXTAREA')
})

it('offers to save a word looked up offline for later', async () => {
  selectText(document.getElementById('word'))
  doubleShift()
  respond({ success: false, reason: 'offline' })
  const buttons = () => [
    ...document.querySelector('.dicto-container').shadowRoot.querySelectorAll('button'),
  ]
  await vi.waitFor(() => expect(buttons().map((b) => b.textContent)).toContain('Save for later'))

  chrome.runtime.sendMessage.mockImplementation((message, callback) => callback({ success: true }))
  await act(async () =>
    buttons()
      .find((b) => b.textContent === 'Save for later')
      .click(),
  )
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'saveLater', text: 'serendipity' }),
    expect.any(Function),
  )
  expect(popupText()).toContain("Dicto will look it up when you're back online")
})

it("keeps the popup in Dicto's own reading direction on a right-to-left page", () => {
  document.documentElement.dir = 'rtl'
  selectText(document.getElementById('word'))
  doubleShift()
  document.documentElement.dir = ''
  const host = document.querySelector('.dicto-container')
  expect(host.shadowRoot.querySelector('[aria-live]').getAttribute('dir')).toBe('ltr')
})

it('still shows the menu result when the selection is gone', async () => {
  window.getSelection().removeAllRanges()
  expect(await deliverMessage({ type: 'show', text: 'harbour' })).toEqual({ shown: true })
  expect(lastMessage()).toMatchObject({ type: 'translate', text: 'harbour' })
  expect(document.querySelector('.dicto-container').style.top).toBe('16px')
})

it("sends the page's declared language with the lookup", () => {
  document.documentElement.lang = 'de-DE'
  document.body.innerHTML = '<p>Er ist <span id="word">Gift</span> für Hunde.</p>'
  selectText(document.getElementById('word'))
  doubleShift()
  document.documentElement.lang = ''

  expect(lastMessage()).toMatchObject({ text: 'Gift', pageLanguage: 'de-DE' })
})

it('sends the language declared closest to the selection, such as a post marked as German', () => {
  document.documentElement.lang = 'en'
  document.body.innerHTML =
    '<article lang="de"><p>Das ist <span id="word">Gift</span>.</p></article><p lang="">x</p>'
  selectText(document.getElementById('word'))
  doubleShift()
  document.documentElement.lang = ''

  expect(lastMessage()).toMatchObject({ text: 'Gift', pageLanguage: 'de' })
})

it('keeps the script or region of a Chinese page', () => {
  document.documentElement.lang = 'zh-TW'
  document.body.innerHTML = '<h1 id="word">電腦</h1>'
  selectText(document.getElementById('word'))
  doubleShift()
  document.documentElement.lang = ''

  expect(lastMessage()).toMatchObject({ text: '電腦', pageLanguage: 'zh-TW' })
})
