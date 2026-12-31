import { act } from 'react'
import { vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

import en from '../../public/_locales/en/messages.json'

// chrome.i18n backed by a messages.json, English unless a test switches it
let messages = en
let uiLanguage = 'en-US'
export function useMessages(next, language = 'en-US') {
  messages = next
  uiLanguage = language
}
const i18n = {
  getUILanguage: () => uiLanguage,
  getMessage: (key, substitutions = []) =>
    (messages[key]?.message ?? '').replace(/\$(\d)|\$\$/g, (match, index) =>
      index ? (substitutions[index - 1] ?? '') : '$',
    ),
}

// listeners the code under test registered with chrome.runtime.onMessage
const messageListeners = []

// delivers a message as the background would, resolving with the listener's reply
export function deliverMessage(message) {
  return new Promise((resolve) =>
    messageListeners.forEach((listener) => listener(message, {}, resolve)),
  )
}

// in-memory chrome.storage.local that fires onChanged like the real one
const store = {}
const changeListeners = []

function pick(keys) {
  const list = keys == null ? Object.keys(store) : [].concat(keys)
  return Object.fromEntries(
    list.filter((k) => k in store).map((k) => [k, structuredClone(store[k])]),
  )
}

globalThis.chrome = {
  i18n,
  storage: {
    local: {
      get: vi.fn((keys, callback) => {
        const result = pick(keys)
        callback?.(result)
        return Promise.resolve(result)
      }),
      set: vi.fn((items, callback) => {
        const changes = {}
        for (const [key, value] of Object.entries(items)) {
          changes[key] = { oldValue: store[key], newValue: structuredClone(value) }
          store[key] = structuredClone(value)
        }
        changeListeners.forEach((listener) => listener(changes, 'local'))
        callback?.()
        return Promise.resolve()
      }),
      remove: vi.fn((keys, callback) => {
        const changes = {}
        for (const key of [].concat(keys).filter((k) => k in store)) {
          changes[key] = { oldValue: store[key] }
          delete store[key]
        }
        changeListeners.forEach((listener) => listener(changes, 'local'))
        callback?.()
        return Promise.resolve()
      }),
    },
    onChanged: {
      addListener: (listener) => changeListeners.push(listener),
      removeListener: (listener) => {
        const index = changeListeners.indexOf(listener)
        if (index >= 0) changeListeners.splice(index, 1)
      },
    },
  },
  runtime: {
    sendMessage: vi.fn(),
    onMessage: { addListener: (listener) => messageListeners.push(listener) },
    getManifest: () => ({ version: '1.1.0' }),
    getURL: (path) => `chrome-extension://dicto/${path}`,
  },
}

export function resetStorage(items = {}) {
  Object.keys(store).forEach((key) => delete store[key])
  Object.assign(store, structuredClone(items))
}

export function readStorage(key) {
  return structuredClone(store[key])
}

// jsdom has no ResizeObserver; tests trigger resizes by hand
const resizeObservers = new Set()

globalThis.ResizeObserver = class {
  constructor(callback) {
    this.callback = callback
  }
  observe() {
    resizeObservers.add(this)
  }
  disconnect() {
    resizeObservers.delete(this)
  }
}

export function triggerResize() {
  act(() => resizeObservers.forEach((observer) => observer.callback([])))
}

// jsdom has no layout, so Range rects are stubbed per test
Range.prototype.getBoundingClientRect ??= () => new DOMRect()

export function press(key, options = {}) {
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...options }))
  })
}

export function doubleShift() {
  press('Shift', { shiftKey: true })
  press('Shift', { shiftKey: true })
}

export function selectText(node) {
  const range = document.createRange()
  range.selectNodeContents(node.firstChild ?? node)
  window.getSelection().removeAllRanges()
  window.getSelection().addRange(range)
}
