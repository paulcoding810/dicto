import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { readStorage, resetStorage } from '../test/setup'

const listeners = {}
const listen = (name) => ({ addListener: (fn) => (listeners[name] = fn) })

beforeAll(async () => {
  Object.assign(chrome, {
    action: {
      onClicked: listen('click'),
      setBadgeText: vi.fn(),
      setBadgeBackgroundColor: vi.fn(),
      setBadgeTextColor: vi.fn(),
    },
    alarms: { onAlarm: listen('alarm'), create: vi.fn() },
    tabs: { create: vi.fn(), sendMessage: vi.fn(), query: vi.fn(async () => []), update: vi.fn() },
    windows: { create: vi.fn(async () => ({ id: 41, tabs: [{ id: 42 }] })), update: vi.fn() },
    contextMenus: {
      create: vi.fn(),
      removeAll: vi.fn((callback) => callback?.()),
      onClicked: listen('menu'),
    },
    i18n: { getUILanguage: () => 'de-DE', detectLanguage: vi.fn() },
    permissions: { contains: vi.fn(async () => true) },
  })
  Object.assign(chrome.runtime, {
    onInstalled: listen('installed'),
    onMessage: listen('message'),
    onStartup: listen('startup'),
  })
  await import('./index')
})

beforeEach(() => resetStorage({ tutorialSeen: true }))

it('translates into the browser language on a fresh install', async () => {
  await listeners.installed({ reason: 'install' })
  expect(readStorage('targetLanguage')).toBe('de')
})

it('keeps Vietnamese for upgrading users who never chose a language', async () => {
  await listeners.installed({ reason: 'update' })
  expect(readStorage('targetLanguage')).toBe('vi')
})

it('never overrides a language the user chose', async () => {
  resetStorage({ tutorialSeen: true, targetLanguage: 'fr' })
  await listeners.installed({ reason: 'update' })
  expect(readStorage('targetLanguage')).toBe('fr')
})

it('removes a word on Undo whatever its case', async () => {
  resetStorage({ history: [{ text: 'harbour', translation: {}, timestamp: 1 }] })
  const response = await new Promise((resolve) =>
    listeners.message({ type: 'unsave', text: 'Harbour' }, {}, resolve),
  )
  expect(response.success).toBe(true)
  expect(readStorage('history')).toEqual([])
})

const ask = (message) => new Promise((resolve) => listeners.message(message, {}, resolve))

it('reschedules a forgotten word as a lapse and can put it back', async () => {
  const learned = {
    due: Date.now() + 60 * 864e5,
    interval: 60,
    ease: 2.6,
    reps: 6,
    lapses: 0,
    last: 1,
    introduced: 1,
  }
  resetStorage({ history: [{ text: 'serendipity', translation: {}, timestamp: 1, srs: learned }] })

  const response = await ask({ type: 'forgot', text: 'Serendipity' })
  const card = readStorage('history')[0].srs
  expect(card).toMatchObject({ reps: 0, interval: 0, lapses: 1 })
  expect(card.due - Date.now()).toBeLessThan(11 * 60e3)
  expect(response.previous).toEqual(learned)
  expect(response.saved).toMatchObject({ isNew: false, forgotten: true, due: card.due })

  await ask({ type: 'setCard', text: 'serendipity', srs: response.previous })
  expect(readStorage('history')[0].srs).toEqual(learned)
})

it.each([
  ['offline', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['rate-limited', () => Promise.resolve(new Response('', { status: 429 }))],
  ['google', () => Promise.resolve(new Response('', { status: 500 }))],
])('reports why a lookup failed: %s', async (reason, fetch) => {
  vi.stubGlobal('fetch', vi.fn(fetch))
  const response = await ask({ type: 'translate', text: 'harbour', shouldSave: true })
  vi.unstubAllGlobals()

  expect(response).toMatchObject({ success: false, reason })
  expect(readStorage('history')).toBeUndefined()
})

const googleResult = {
  sentences: [{ trans: 'đêm (Google)', orig: 'nuit' }, { src_translit: 'nɥi' }],
  dict: [{ pos: 'noun', terms: ['đêm'] }],
  src: 'fr',
}
const deepl = { translations: [{ detected_source_language: 'FR', text: 'ban đêm' }] }
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })

function stubFetch({ google = () => json(googleResult), deeplReply = () => json(deepl) } = {}) {
  const fetch = vi.fn(async (url) => (String(url).includes('deepl.com') ? deeplReply() : google()))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const deeplSettings = {
  targetLanguage: 'vi',
  translationEngine: 'deepl',
  deeplKey: 'key:fx',
  deeplTargets: ['VI', 'DE'],
}

it("uses DeepL's translation with Google's dictionary details", async () => {
  resetStorage(deeplSettings)
  stubFetch()
  const response = await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  vi.unstubAllGlobals()

  const { parseResult } = await import('../utils/translate')
  expect(parseResult(response.result)).toMatchObject({
    trans: 'ban đêm',
    orig: 'nuit',
    translit: 'nɥi',
    dict: googleResult.dict,
    src: 'fr',
    engine: 'deepl',
  })
})

it('remembers why DeepL stopped working, and forgets once it works again', async () => {
  resetStorage(deeplSettings)
  stubFetch({ deeplReply: () => json({}, 456) })
  await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  expect(readStorage('deeplFailure')).toMatchObject({ code: 'deeplQuota' })

  stubFetch()
  await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  expect(readStorage('deeplFailure')).toBeUndefined()

  // without permission to reach DeepL, Google is used and the reason is kept
  chrome.permissions.contains.mockResolvedValueOnce(false)
  await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  expect(readStorage('deeplFailure')).toMatchObject({ code: 'deeplPermission' })
  vi.unstubAllGlobals()
})

it('falls back to Google when DeepL fails, and to DeepL when Google fails', async () => {
  resetStorage(deeplSettings)
  stubFetch({ deeplReply: () => json({}, 456) })
  let response = await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  expect(response.result.sentences[0].trans).toBe('đêm (Google)')
  expect(response.result.engine).toBeUndefined()

  stubFetch({ google: () => Promise.reject(new TypeError('Failed to fetch')) })
  response = await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  vi.unstubAllGlobals()
  expect(response).toMatchObject({ success: true, result: { engine: 'deepl', src: 'fr' } })
  expect(response.result.sentences[0].trans).toBe('ban đêm')
})

it('only calls DeepL when chosen, permitted and the language is supported', async () => {
  const deeplCalls = (fetch) =>
    fetch.mock.calls.filter(([url]) => String(url).includes('deepl')).length

  for (const settings of [
    { ...deeplSettings, translationEngine: 'google' },
    { ...deeplSettings, targetLanguage: 'ja' },
    { ...deeplSettings, deeplKey: '' },
  ]) {
    resetStorage(settings)
    const fetch = stubFetch()
    await ask({ type: 'translate', text: 'nuit', shouldSave: false })
    expect(deeplCalls(fetch)).toBe(0)
  }

  resetStorage(deeplSettings)
  chrome.permissions.contains.mockResolvedValueOnce(false)
  const fetch = stubFetch()
  await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  vi.unstubAllGlobals()
  expect(deeplCalls(fetch)).toBe(0)
})

it('saves the context sent with a lookup or a Save click', async () => {
  const context = { sentence: 'The harbour was calm.', title: 'Port', url: 'https://port.example/' }
  resetStorage({ targetLanguage: 'vi' })
  stubFetch()
  await ask({ type: 'translate', text: 'harbour', shouldSave: true, context })
  await ask({ type: 'save', text: 'calm', translation: { trans: 'yên' }, context })
  vi.unstubAllGlobals()

  expect(readStorage('history').map((item) => item.context)).toEqual([context, context])
})

it('adds "Translate with Dicto" to the menu for selected text', () => {
  expect(chrome.contextMenus.create).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'dicto-translate', contexts: ['selection'] }),
  )
})

it('shows a menu translation in the page, or in a window where it cannot', async () => {
  const tab = { id: 7, title: 'Some page', url: 'https://example.com/a?b=1' }
  chrome.tabs.sendMessage.mockResolvedValueOnce({ shown: true })
  await listeners.menu(
    { menuItemId: 'dicto-translate', selectionText: ' harbour, ', frameId: 3 },
    tab,
  )
  expect(chrome.tabs.sendMessage).toHaveBeenLastCalledWith(
    7,
    { type: 'show', text: 'harbour' },
    { frameId: 3 },
  )
  expect(chrome.windows.create).not.toHaveBeenCalled()

  // PDFs, browser pages and file:// pages have no content script to answer
  chrome.tabs.sendMessage.mockRejectedValueOnce(new Error('Could not establish connection'))
  await listeners.menu(
    {
      menuItemId: 'dicto-translate',
      selectionText: 'harbour',
      frameId: 0,
      pageUrl: 'https://example.com/a.pdf?x=1',
    },
    tab,
  )
  const { url, type } = chrome.windows.create.mock.calls.at(-1)[0]
  expect(type).toBe('popup')
  const params = new URL(url).searchParams
  expect(Object.fromEntries(params)).toEqual({
    text: 'harbour',
    title: 'Some page',
    url: 'https://example.com/a.pdf',
  })
})

it('reuses one lookup window for words looked up where the popup cannot show, even after a restart', async () => {
  const tab = { id: 7, title: 'A PDF', url: 'https://example.com/a.pdf' }
  const lookUp = (text) => {
    chrome.tabs.sendMessage.mockRejectedValueOnce(new Error('Could not establish connection'))
    return listeners.menu({ menuItemId: 'dicto-translate', selectionText: text, frameId: 0 }, tab)
  }
  // the browser's list of open Dicto pages, which outlives the background worker
  let open = []
  chrome.runtime.getContexts = vi.fn(async () => open)
  chrome.windows.create.mockClear()
  chrome.windows.create.mockImplementation(async ({ url }) => {
    open = [{ contextType: 'TAB', documentUrl: url, tabId: 42, windowId: 41 }]
    return { id: 41, tabs: [{ id: 42 }] }
  })
  chrome.tabs.update.mockClear()

  await lookUp('harbour')
  await lookUp('compass')
  expect(chrome.windows.create).toHaveBeenCalledTimes(1)
  const [tabId, { url }] = chrome.tabs.update.mock.calls.at(-1)
  expect(tabId).toBe(42)
  expect(new URL(url).searchParams.get('text')).toBe('compass')
  expect(chrome.windows.update).toHaveBeenLastCalledWith(41, { focused: true })

  // a window left open from before the worker restarted is found again
  open = [
    {
      contextType: 'TAB',
      documentUrl: 'chrome-extension://dicto/lookup.html?text=a',
      tabId: 77,
      windowId: 76,
    },
  ]
  await lookUp('again')
  expect(chrome.tabs.update.mock.calls.at(-1)[0]).toBe(77)
  expect(chrome.windows.create).toHaveBeenCalledTimes(1)

  // once the window is closed, the next lookup opens a new one
  open = []
  await lookUp('lighthouse')
  expect(chrome.windows.create).toHaveBeenCalledTimes(2)
})

const sourceOf = (fetch) =>
  new URL(
    fetch.mock.calls.find(([url]) => String(url).includes('translate_a'))[0],
  ).searchParams.get('sl')
const detected = (language, isReliable = true) =>
  chrome.i18n.detectLanguage.mockResolvedValueOnce({
    isReliable,
    languages: [{ language, percentage: 90 }],
  })
const sentence = 'Der Pilz sieht harmlos aus, aber er ist Gift für Hunde.'

it("looks a short word up in its sentence's language", async () => {
  resetStorage({ targetLanguage: 'vi' })
  detected('de')
  let fetch = stubFetch()
  await ask({
    type: 'translate',
    text: 'Gift',
    shouldSave: false,
    context: { sentence },
    pageLanguage: 'de',
  })
  expect(sourceOf(fetch)).toBe('de')

  // an unsure guess falls back to the page's declared language
  detected('en', false)
  fetch = stubFetch()
  await ask({
    type: 'translate',
    text: 'pain',
    shouldSave: false,
    context: { sentence: 'Du pain.' },
    pageLanguage: 'fr',
  })
  expect(sourceOf(fetch)).toBe('fr')
  vi.unstubAllGlobals()
})

it('asks Google to detect the language when the guessed one leaves the word untranslated', async () => {
  resetStorage({ targetLanguage: 'vi' })
  const reply = (src, trans) => () => json({ sentences: [{ trans, orig: 'serendipity' }], src })
  const sources = () =>
    fetch.mock.calls
      .filter(([url]) => String(url).includes('translate_a'))
      .map(([url]) => new URL(url).searchParams.get('sl'))

  // an English word quoted in a French sentence
  detected('fr')
  let fetch = vi
    .fn()
    .mockImplementationOnce(reply('fr', 'Serendipity '))
    .mockImplementationOnce(reply('en', 'sự tình cờ'))
  vi.stubGlobal('fetch', fetch)
  let response = await ask({
    type: 'translate',
    text: 'serendipity',
    shouldSave: true,
    context: { sentence: 'Le mot serendipity est difficile à traduire en français.' },
  })
  expect(sources()).toEqual(['fr', 'auto'])
  expect(response.result).toMatchObject({ src: 'en', sentences: [{ trans: 'sự tình cờ' }] })
  expect(readStorage('history')[0].translation).toMatchObject({ src: 'en', trans: 'sự tình cờ' })

  // a name stays the same either way, so the first answer is kept
  detected('de')
  fetch = vi
    .fn()
    .mockImplementationOnce(reply('de', 'Berlin'))
    .mockImplementationOnce(reply('en', 'Berlin'))
  vi.stubGlobal('fetch', fetch)
  response = await ask({
    type: 'translate',
    text: 'Berlin',
    shouldSave: false,
    context: { sentence: 'Ich wohne seit Jahren in Berlin.' },
  })
  expect(response.result.src).toBe('de')

  // a translated word needs no second request
  detected('de')
  fetch = stubFetch()
  await ask({ type: 'translate', text: 'Gift', shouldSave: false, context: { sentence } })
  expect(sources()).toEqual(['de'])
  vi.unstubAllGlobals()
})

it('translates again from a picked language and updates only a saved word', async () => {
  const learned = { due: 1, interval: 5, ease: 2.5, reps: 2, lapses: 0, last: 1, introduced: 1 }
  resetStorage({
    targetLanguage: 'vi',
    history: [
      { text: 'Gift', translation: { trans: 'Quà', src: 'en' }, timestamp: 1, srs: learned },
    ],
  })
  let fetch = stubFetch({
    google: () => json({ sentences: [{ trans: 'Gift', orig: 'Gift' }], src: 'de' }),
  })
  const response = await ask({ type: 'retranslate', text: 'Gift', source: 'de' })
  // the reader's choice is final, even when Google leaves the word unchanged
  expect(sourceOf(fetch)).toBe('de')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(response).toMatchObject({ success: true, target: 'vi', result: { src: 'de' } })
  const [item] = readStorage('history')
  expect(item).toMatchObject({
    translation: { trans: 'Gift', src: 'de' },
    srs: learned,
    timestamp: 1,
  })

  fetch = stubFetch()
  await ask({ type: 'retranslate', text: 'nuit', source: 'fr' })
  expect(readStorage('history').map((entry) => entry.text)).toEqual(['Gift'])
  vi.unstubAllGlobals()
})

it('drops a saved meaning the picked language no longer lists', async () => {
  const saved = (meaning) =>
    resetStorage({
      targetLanguage: 'vi',
      history: [{ text: 'Gift', translation: { trans: 'quà', src: 'en' }, timestamp: 1, meaning }],
    })
  stubFetch({
    google: () =>
      json({
        sentences: [{ trans: 'thuốc độc', orig: 'Gift' }],
        dict: [{ pos: 'noun', terms: ['thuốc độc', 'chất độc'] }],
        src: 'de',
      }),
  })
  saved('năng khiếu')
  await ask({ type: 'retranslate', text: 'Gift', source: 'de' })
  expect(readStorage('history')[0]).not.toHaveProperty('meaning')

  saved('chất độc')
  await ask({ type: 'retranslate', text: 'Gift', source: 'de' })
  expect(readStorage('history')[0].meaning).toBe('chất độc')
  vi.unstubAllGlobals()
})

it('keeps a word looked up offline and saves it once lookups work again', async () => {
  resetStorage({ targetLanguage: 'vi', history: [] })
  const context = {
    sentence: 'Boats waited in the harbour.',
    title: 'Sea',
    url: 'https://example.com/',
  }
  expect(await ask({ type: 'saveLater', text: 'harbour', context })).toMatchObject({
    success: true,
  })
  expect(readStorage('pendingLookups')).toEqual([{ text: 'harbour', context }])

  stubFetch()
  await ask({ type: 'translate', text: 'nuit', shouldSave: true, context: null })
  await vi.waitFor(() => expect(readStorage('pendingLookups')).toEqual([]), { timeout: 4000 })
  const saved = readStorage('history').find((item) => item.text === 'harbour')
  expect(saved).toMatchObject({ context, translation: { trans: 'đêm (Google)' } })
  expect(saved.srs).toBeDefined()
  vi.unstubAllGlobals()
})

it('looks up an imported word list in the background, keeping given meanings', async () => {
  resetStorage({ targetLanguage: 'vi', history: [], pendingLookups: [] })
  stubFetch()
  await ask({ type: 'queueWords', words: [{ text: 'Haus' }, { text: 'Baum', meaning: 'cây' }] })
  await vi.waitFor(() => expect(readStorage('history')).toHaveLength(2), { timeout: 4000 })
  expect(readStorage('pendingLookups')).toEqual([])
  const baum = readStorage('history').find((item) => item.text === 'Baum')
  expect(baum).toMatchObject({ meaning: 'cây', translation: { trans: 'đêm (Google)' } })
  vi.unstubAllGlobals()
})

it('looks an imported list up in the language of the whole list', async () => {
  resetStorage({ targetLanguage: 'vi', history: [], pendingLookups: [] })
  detected('de')
  const fetch = stubFetch({
    google: () => json({ sentences: [{ trans: 'Haus', orig: 'Haus' }], src: 'de' }),
  })
  await ask({
    type: 'queueWords',
    words: [{ text: 'Haus' }, { text: 'Fenster', meaning: 'cửa sổ' }],
  })
  await vi.waitFor(() => expect(readStorage('pendingLookups')).toEqual([]), { timeout: 4000 })
  const sources = fetch.mock.calls
    .filter(([url]) => String(url).includes('translate_a'))
    .map(([url]) => new URL(url).searchParams.get('sl'))
  // Haus came back unchanged, so Google's own detection was asked once more
  expect(sources).toEqual(['de', 'auto', 'de'])
  // an unchanged word is still kept when the list gave it a meaning
  expect(readStorage('history').map((item) => item.text)).toEqual(['Fenster'])
  vi.unstubAllGlobals()
})

it('looks an imported list up in the language the reader chose', async () => {
  resetStorage({ targetLanguage: 'vi', history: [], pendingLookups: [] })
  const fetch = stubFetch()
  await ask({ type: 'queueWords', words: [{ text: 'Haus' }], source: 'de' })
  await vi.waitFor(() => expect(readStorage('pendingLookups')).toEqual([]), { timeout: 4000 })
  expect(sourceOf(fetch)).toBe('de')
  vi.unstubAllGlobals()
})

it('looks queued words up one at a time with a pause, using Google only', async () => {
  resetStorage({ ...deeplSettings, history: [], pendingLookups: [] })
  vi.useFakeTimers({ shouldAdvanceTime: false })
  const fetch = stubFetch()
  const googleCalls = () =>
    fetch.mock.calls.filter(([url]) => String(url).includes('translate_a')).length
  await ask({ type: 'queueWords', words: [{ text: 'Haus' }, { text: 'Baum' }], source: 'de' })
  await vi.waitFor(() => expect(googleCalls()).toBe(1))
  await vi.advanceTimersByTimeAsync(1000)
  expect(googleCalls()).toBe(1)
  await vi.advanceTimersByTimeAsync(1000)
  await vi.waitFor(() => expect(googleCalls()).toBe(2))
  expect(fetch.mock.calls.some(([url]) => String(url).includes('deepl.com'))).toBe(false)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('waits a while after Google refuses before trying the queue again', async () => {
  resetStorage({ targetLanguage: 'vi', history: [], pendingLookups: [] })
  let fetch = stubFetch({ google: () => json({}, 429) })
  await ask({ type: 'queueWords', words: [{ text: 'Haus' }], source: 'de' })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 20))

  // a lookup soon after doesn't set the queue off again
  fetch = stubFetch()
  await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(readStorage('pendingLookups')).toHaveLength(1)

  // the half-hourly alarm tries again
  await listeners.alarm({ name: 'pending' })
  expect(readStorage('pendingLookups')).toEqual([])
  vi.unstubAllGlobals()
})

it('lists queued words that came back untranslated instead of dropping them', async () => {
  resetStorage({ targetLanguage: 'vi', history: [], pendingLookups: [] })
  stubFetch({ google: () => json({ sentences: [{ trans: 'Pizza', orig: 'Pizza' }], src: 'de' }) })
  await ask({ type: 'queueWords', words: [{ text: 'Pizza' }], source: 'de' })
  await vi.waitFor(() => expect(readStorage('pendingLookups')).toEqual([]))
  expect(readStorage('history')).toEqual([])
  expect(readStorage('skippedLookups')).toEqual(['Pizza'])
  vi.unstubAllGlobals()
})

it('keeps waiting words when the lookup still fails', async () => {
  resetStorage({
    targetLanguage: 'vi',
    history: [],
    pendingLookups: [{ text: 'harbour', context: null }],
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }),
  )
  await listeners.alarm({ name: 'pending' })
  expect(readStorage('pendingLookups')).toEqual([{ text: 'harbour', context: null }])
  expect(readStorage('history')).toEqual([])
  vi.unstubAllGlobals()
})

it("doesn't save a word that comes back untranslated", async () => {
  resetStorage({ targetLanguage: 'en', history: [] })
  stubFetch({ google: () => json({ sentences: [{ trans: 'Gift', orig: 'Gift' }], src: 'en' }) })
  const response = await ask({ type: 'translate', text: 'Gift', shouldSave: true, context: null })
  expect(response).toMatchObject({ success: true, saved: null, untranslated: true })
  expect(readStorage('history')).toEqual([])
  vi.unstubAllGlobals()
})

it('keeps treating a saved word as saved when it comes back untranslated', async () => {
  const card = {
    due: Date.now() + 5 * 864e5,
    interval: 5,
    ease: 2.5,
    reps: 2,
    lapses: 0,
    last: 1,
    introduced: 1,
  }
  resetStorage({
    targetLanguage: 'vi',
    history: [
      {
        text: 'Fenster',
        translation: { trans: 'cửa sổ', src: 'de' },
        meaning: 'ô cửa',
        timestamp: 1,
        srs: card,
      },
    ],
  })
  stubFetch({
    google: () => json({ sentences: [{ trans: 'Fenster', orig: 'Fenster' }], src: 'de' }),
  })
  const context = { sentence: 'Mach das Fenster zu.', title: 'Haus', url: 'https://example.com/' }
  const response = await ask({ type: 'translate', text: 'Fenster', shouldSave: true, context })
  expect(response).toMatchObject({ success: true, saved: { isNew: false, meaning: 'ô cửa' } })
  expect(response.untranslated).toBeUndefined()
  const [saved] = readStorage('history')
  // the earlier, better translation stays; the new sentence is recorded
  expect(saved).toMatchObject({ translation: { trans: 'cửa sổ' }, context, srs: card })
  vi.unstubAllGlobals()
})

it('tells DeepL the picked language too', async () => {
  resetStorage(deeplSettings)
  const fetch = stubFetch()
  await ask({ type: 'retranslate', text: 'Gift', source: 'de' })
  const [, request] = fetch.mock.calls.find(([url]) => String(url).includes('deepl.com'))
  expect(JSON.parse(request.body)).toMatchObject({ source_lang: 'DE', target_lang: 'VI' })

  fetch.mockClear()
  await ask({ type: 'translate', text: 'nuit', shouldSave: false })
  const [, guessed] = fetch.mock.calls.find(([url]) => String(url).includes('deepl.com'))
  expect(JSON.parse(guessed.body).source_lang).toBeUndefined()
  vi.unstubAllGlobals()
})

it('never guesses the language the reader translates into, as in a Vietnamese lesson on an English word', async () => {
  resetStorage({ targetLanguage: 'vi' })
  detected('vi')
  let fetch = stubFetch()
  await ask({
    type: 'translate',
    text: 'serendipity',
    shouldSave: false,
    context: { sentence: 'Từ serendipity có nghĩa là một sự tình cờ may mắn.' },
  })
  expect(fetch.mock.calls.filter(([url]) => String(url).includes('translate_a'))).toHaveLength(1)
  expect(sourceOf(fetch)).toBe('auto')

  // the same holds for a page labelled in the reader's language
  detected('vi', false)
  fetch = stubFetch()
  await ask({
    type: 'translate',
    text: 'serendipity',
    shouldSave: false,
    context: { sentence: 'serendipity' },
    pageLanguage: 'vi-VN',
  })
  expect(sourceOf(fetch)).toBe('auto')
  vi.unstubAllGlobals()
})

it('sets, keeps and clears the meaning a reader chose', async () => {
  resetStorage({ history: [{ text: 'bank', translation: { trans: 'ngân hàng' }, timestamp: 1 }] })
  await ask({ type: 'setMeaning', text: 'Bank', meaning: 'bờ sông' })
  expect(readStorage('history')[0]).toMatchObject({ text: 'bank', meaning: 'bờ sông' })

  await ask({ type: 'setMeaning', text: 'bank', meaning: null })
  expect(readStorage('history')[0]).not.toHaveProperty('meaning')

  await ask({ type: 'save', text: 'spring', translation: { trans: 'mùa xuân' }, meaning: 'lò xo' })
  expect(readStorage('history')[0]).toMatchObject({ text: 'spring', meaning: 'lò xo' })
})

it('looks a saved word up again in the language it was saved in, unless its sentence says otherwise', async () => {
  resetStorage({
    targetLanguage: 'vi',
    history: [{ text: 'Hund', translation: { trans: 'con chó', src: 'de' }, timestamp: 1 }],
  })
  let fetch = stubFetch()
  await ask({ type: 'translate', text: 'Hund', shouldSave: false, context: null })
  expect(sourceOf(fetch)).toBe('de')

  detected('en')
  fetch = stubFetch()
  await ask({
    type: 'translate',
    text: 'Hund',
    shouldSave: false,
    context: { sentence: 'Hund is the name of the dog in this English story.' },
  })
  expect(sourceOf(fetch)).toBe('en')
  vi.unstubAllGlobals()
})

it("uses Google's own detection for longer selections or without any hint", async () => {
  resetStorage({ targetLanguage: 'vi' })
  let fetch = stubFetch()
  await ask({
    type: 'translate',
    text: 'Gift für Hunde ist',
    shouldSave: false,
    context: { sentence },
    pageLanguage: 'de',
  })
  expect(sourceOf(fetch)).toBe('auto')

  fetch = stubFetch()
  await ask({ type: 'translate', text: 'Gift', shouldSave: false, context: null })
  expect(sourceOf(fetch)).toBe('auto')
  vi.unstubAllGlobals()
})

it("maps the browser's language codes to Google's", async () => {
  resetStorage({ targetLanguage: 'vi' })
  for (const [code, google] of [
    ['he', 'iw'],
    ['zh-Hant', 'zh-TW'],
    ['zh', 'zh-CN'],
    ['xx', 'auto'],
  ]) {
    detected(code)
    const fetch = stubFetch()
    await ask({
      type: 'translate',
      text: 'word',
      shouldSave: false,
      context: { sentence: 'Some sentence here.' },
    })
    expect(sourceOf(fetch)).toBe(google)
  }
  vi.unstubAllGlobals()
})

it('counts the badge down to the daily goal', async () => {
  const { dayKey } = await import('../utils/stats')
  const due = Array.from({ length: 10 }, (_, i) => ({
    text: `w${i}`,
    translation: {},
    timestamp: i,
    srs: {
      due: Date.now() - 1,
      interval: 3,
      ease: 2.5,
      reps: 2,
      lapses: 0,
      last: 1,
      introduced: 1,
    },
  }))
  resetStorage({ dailyGoal: 5, reviewLog: { [dayKey(Date.now())]: 3 } })
  await chrome.storage.local.set({ history: due })
  await vi.waitFor(() => expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '2' }))

  await chrome.storage.local.set({ reviewLog: { [dayKey(Date.now())]: 5 } })
  await vi.waitFor(() => expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' }))
})

it('draws the badge count in white on indigo in every browser', async () => {
  await chrome.storage.local.set({ history: [] })
  await vi.waitFor(() =>
    expect(chrome.action.setBadgeTextColor).toHaveBeenCalledWith({ color: '#ffffff' }),
  )
  expect(chrome.action.setBadgeBackgroundColor).toHaveBeenCalledWith({ color: '#4f46e5' })
})

it('switches to an open Dicto tab instead of opening another', async () => {
  chrome.tabs.create.mockClear()
  chrome.runtime.getContexts = vi.fn(async () => [
    {
      contextType: 'TAB',
      tabId: 9,
      windowId: 1,
      documentUrl: 'chrome-extension://dicto/lookup.html?text=a',
    },
    {
      contextType: 'TAB',
      tabId: 4,
      windowId: 2,
      documentUrl: 'chrome-extension://dicto/options.html#words',
    },
  ])
  await listeners.click({ id: 1 })
  expect(chrome.tabs.update).toHaveBeenCalledWith(4, { active: true })
  expect(chrome.windows.update).toHaveBeenCalledWith(2, { focused: true })
  expect(chrome.tabs.create).not.toHaveBeenCalled()

  chrome.runtime.getContexts.mockResolvedValueOnce([])
  await listeners.click({ id: 1 })
  expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://dicto/options.html' })
})

it('asks Google for labels in the target language', async () => {
  resetStorage({ targetLanguage: 'vi' })
  const fetch = stubFetch()
  await ask({ type: 'translate', text: 'harbour', shouldSave: false })
  vi.unstubAllGlobals()
  const url = new URL(fetch.mock.calls.find(([u]) => String(u).includes('translate_a'))[0])
  expect(url.searchParams.get('hl')).toBe('vi')
})
