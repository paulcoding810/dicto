import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { translateOnDevice } from './onDevice'

let availability
let detection
let created

function installApis({ detected = 'fr', isReliable = true } = {}) {
  availability = 'available'
  detection = { isReliable, languages: [{ language: detected, percentage: 99 }] }
  created = []
  chrome.i18n = { detectLanguage: vi.fn(async () => detection) }
  globalThis.Translator = {
    availability: vi.fn(async () => availability),
    create: vi.fn(async (options) => {
      created.push(options)
      return { translate: async (text) => `[${options.targetLanguage}] ${text}` }
    }),
  }
}

beforeEach(() => installApis())

afterEach(() => {
  delete globalThis.Translator
  delete chrome.i18n
  document.documentElement.lang = ''
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('translates with the browser and reports the detected language', async () => {
  expect(await translateOnDevice('bonjour', 'vi')).toEqual({
    trans: '[vi] bonjour',
    orig: 'bonjour',
    src: 'fr',
    onDevice: true,
  })
})

it("maps Google's language codes to the browser's", async () => {
  await translateOnDevice('bonjour', 'zh-TW')
  await translateOnDevice('bonjour', 'iw')
  expect(created.map((options) => options.targetLanguage)).toEqual(['zh-Hant', 'he'])
})

it('gives up when the browser has no translator', async () => {
  delete globalThis.Translator
  expect(await translateOnDevice('bonjour', 'vi')).toBeNull()
})

it('gives up when the language cannot be detected or the pair is unsupported', async () => {
  installApis({ detected: 'und' })
  expect(await translateOnDevice('???', 'vi')).toBeNull()

  installApis()
  availability = 'unavailable'
  expect(await translateOnDevice('bonjour', 'vi')).toBeNull()
})

// browsers only download a model right after a click, so without one it asks for it
it('asks for a download instead of starting one on its own', async () => {
  availability = 'downloadable'
  expect(await translateOnDevice('bonjour', 'vi')).toBe('download')
  expect(globalThis.Translator.create).not.toHaveBeenCalled()
})

it('downloads and translates when allowed to', async () => {
  availability = 'downloadable'
  expect(await translateOnDevice('bonjour', 'vi', { download: true })).toMatchObject({
    trans: '[vi] bonjour',
  })
})

it('does not offer a download while offline', async () => {
  availability = 'downloadable'
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  expect(await translateOnDevice('bonjour', 'vi')).toBeNull()
  expect(await translateOnDevice('bonjour', 'vi', { download: true })).toBeNull()
})

it('gives up instead of hanging when a model never finishes downloading', async () => {
  vi.useFakeTimers()
  availability = 'downloadable'
  globalThis.Translator.create = vi.fn(() => new Promise(() => {}))
  const result = translateOnDevice('bonjour', 'vi', { download: true })
  await vi.advanceTimersByTimeAsync(121000)
  expect(await result).toBeNull()
})

it("uses the page's language when one word can't be detected reliably", async () => {
  installApis({ detected: 'en', isReliable: false })
  document.documentElement.lang = 'fr-FR'
  expect(await translateOnDevice('nuit', 'vi')).toMatchObject({ src: 'fr' })
})

it('prefers the language declared around the selection over the page language', async () => {
  installApis({ detected: 'en', isReliable: false })
  document.documentElement.lang = 'en'
  expect(await translateOnDevice('nuit', 'vi', { language: 'fr-CA' })).toMatchObject({ src: 'fr' })
})
