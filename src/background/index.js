import { googleLanguage, languageFor } from '../data/languages'
import { deeplOrigins, deeplTarget, deeplTranslate } from './deepl'
import { bindConsoleTag } from '../utils/console'
import { addToHistory, sameWord } from '../utils/history'
import { cleanSelection } from '../utils/text'
import { defaultNewPerDay, dueItems, migrateHistory, review } from '../utils/srs'
import { t } from '../i18n'
import { goalLeft } from '../utils/stats'
import { parseResult } from '../utils/translate'

const maxLength = 5e3
const requestOptions = {
  headers: {
    'User-Agent': 'GoogleTranslate/dicto', // need to set a custom User-Agent to avoid being blocked
    Accept: '*/*',
    'Accept-Language': 'en-GB,en;q=0.5',
    'Alt-Used': 'translate.google.com',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    Priority: 'u=4',
  },
  method: 'GET',
  mode: 'cors',
}

bindConsoleTag('[dicto]')

// the toolbar icon (or its keyboard shortcut) brings back an open Dicto tab before opening one;
// tab addresses are hidden without the tabs permission, but getContexts lists Dicto's own pages
chrome.action.onClicked.addListener(async () => {
  const page = chrome.runtime.getURL('options.html')
  const contexts = (await chrome.runtime.getContexts?.({ contextTypes: ['TAB'] })) ?? []
  const open = contexts.find((context) => context.documentUrl?.startsWith(page))
  if (open) {
    await chrome.tabs.update(open.tabId, { active: true })
    await chrome.windows.update(open.windowId, { focused: true })
    return
  }
  chrome.tabs.create({ url: page })
})

// "Translate with Dicto" in the right-click menu, also where double Shift can't run
chrome.contextMenus.removeAll(() =>
  chrome.contextMenus.create({
    id: 'dicto-translate',
    title: t('menuTranslate'),
    contexts: ['selection'],
  }),
)

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'dicto-translate') return
  const text = cleanSelection(info.selectionText ?? '')
  if (!text) return
  try {
    const reply = await chrome.tabs.sendMessage(
      tab.id,
      { type: 'show', text },
      { frameId: info.frameId ?? 0 },
    )
    if (reply?.shown) return
  } catch {
    // PDFs, browser pages and file:// pages have no content script
  }
  const page = new URL(info.pageUrl ?? tab?.url ?? 'about:blank')
  const params = new URLSearchParams({
    text,
    title: tab?.title ?? '',
    url: page.protocol.startsWith('http') ? `${page.origin}${page.pathname}` : '',
  })
  await showLookupWindow(chrome.runtime.getURL(`lookup.html?${params}`))
})

// one lookup window, reused while it stays open, instead of a new one per word; it is found
// through the browser's list of open Dicto pages, which outlives this background worker
async function showLookupWindow(url) {
  const page = chrome.runtime.getURL('lookup.html')
  const contexts = (await chrome.runtime.getContexts?.({ contextTypes: ['TAB'] })) ?? []
  const open = contexts.find((context) => context.documentUrl?.startsWith(page))
  if (open) {
    try {
      await chrome.tabs.update(open.tabId, { url })
      await chrome.windows.update(open.windowId, { focused: true })
      return
    } catch {
      // closed in the meantime
    }
  }
  await chrome.windows.create({ url, type: 'popup', width: 400, height: 520 })
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install' && reason !== 'update') return
  // new users get their browser language; existing users keep the old Vietnamese default
  const { targetLanguage } = await chrome.storage.local.get(['targetLanguage'])
  if (!targetLanguage) {
    const language = reason === 'install' ? languageFor(chrome.i18n.getUILanguage()) : 'vi'
    await chrome.storage.local.set({ targetLanguage: language })
  }
  if (reason === 'update') {
    const { newPerDay = defaultNewPerDay } = await chrome.storage.local.get(['newPerDay'])
    await updateHistory((history) => migrateHistory(history, Date.now(), newPerDay))
  }
  const { tutorialSeen } = await chrome.storage.local.get(['tutorialSeen'])
  if (!tutorialSeen) {
    chrome.tabs.create({ url: chrome.runtime.getURL('options.html') })
  }
})

const handlers = {
  async translate({ text, shouldSave, context, pageLanguage }) {
    const { history = [] } = await chrome.storage.local.get(['history'])
    const existing = history.find((item) => sameWord(item.text, text))
    const savedSource = existing?.translation?.src
    const source = await sourceLanguageFor(text, context, pageLanguage, savedSource)
    const { result, target } = await translateText(text, source)
    // lookups work again, so words saved while offline can be looked up too
    lookUpPending()
    // a word Google gives back as it is, like "Gift → Gift", would only make a useless card;
    // a word already saved keeps its translation and still gets the new sentence
    const untranslated = unchanged(text, result) && !existing
    const translation =
      unchanged(text, result) && existing ? existing.translation : parseResult(result)
    const saved = shouldSave && !untranslated ? await saveHistory(text, translation, context) : null
    return { result, target, saved, ...(untranslated && { untranslated }) }
  },
  // the reader picked the word's language in the popup; a saved word keeps its progress
  async retranslate({ text, source }) {
    const { result, target } = await translateText(text, source, { retry: false })
    const translation = parseResult(result)
    await updateHistory((history) =>
      history.map((item) => {
        if (!sameWord(item.text, text)) return item
        // a meaning of the word in another language no longer applies
        const { meaning, ...rest } = item
        const kept = meaning && listsMeaning(translation, meaning)
        return { ...rest, translation, ...(kept && { meaning }) }
      }),
    )
    return { result, target }
  },
  // a word met while offline, looked up and saved once lookups work again
  async saveLater({ text, context = null }) {
    const { pendingLookups = [] } = await chrome.storage.local.get(['pendingLookups'])
    if (!pendingLookups.some((item) => sameWord(item.text, text))) {
      await chrome.storage.local.set({ pendingLookups: [...pendingLookups, { text, context }] })
    }
    return {}
  },
  // an imported word list, looked up one word at a time
  async queueWords({ words, source: chosen }) {
    const { pendingLookups = [] } = await chrome.storage.local.get(['pendingLookups'])
    const fresh = words.filter(
      (word) => !pendingLookups.some((item) => sameWord(item.text, word.text)),
    )
    // one word alone is often taken for English; the whole list shows its language
    const source = chosen ?? (await listLanguage(fresh.map((word) => word.text)))
    await chrome.storage.local.set({
      pendingLookups: [
        ...pendingLookups,
        ...fresh.map((word) => ({ context: null, ...word, ...(source && { source }) })),
      ],
    })
    // the reader just asked for these, so they start now even during a pause
    lookUpPending({ force: true })
    return { queued: fresh.length }
  },
  async tts({ text, src }) {
    return { result: await tts(text, src) }
  },
  async save({ text, translation, context, meaning }) {
    return { saved: await saveHistory(text, translation, context, meaning) }
  },
  async setMeaning({ text, meaning }) {
    await updateHistory((history) =>
      history.map((item) => {
        if (!sameWord(item.text, text)) return item
        const { meaning: previous, ...rest } = item
        return meaning ? { ...rest, meaning } : rest
      }),
    )
    return {}
  },
  // the reader met a word again and didn't know it: count it as a lapse
  async forgot({ text }) {
    let previous = null
    let srs = null
    await updateHistory((history) =>
      history.map((item) => {
        if (!sameWord(item.text, text) || !item.srs) return item
        previous = item.srs
        srs = review(item.srs, 'again', Date.now())
        return { ...item, srs }
      }),
    )
    if (!srs) throw new Error(`${text} is not saved`)
    return { previous, saved: { isNew: false, reviewed: true, forgotten: true, due: srs.due } }
  },
  async setCard({ text, srs }) {
    await updateHistory((history) =>
      history.map((item) => (sameWord(item.text, text) ? { ...item, srs } : item)),
    )
    return {}
  },
  async unsave({ text }) {
    await updateHistory((history) => history.filter((item) => !sameWord(item.text, text)))
    return {}
  },
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const handler = handlers[request.type]
  if (!handler) {
    console.warn('Unknown message type:', request.type)
    return false
  }
  handler(request)
    .then((response) => sendResponse({ success: true, ...response }))
    .catch((error) => {
      console.error(`Error handling ${request.type} request:`, error)
      sendResponse({ success: false, error: error.message, reason: error.reason })
    })
  return true // Keep the message channel open for sendResponse
})

// A lone word like "Gift" or "pain" is also English, so Google's own detection gets it
// wrong; for short selections use the language of the sentence it was met in, then the
// page's declared language.
async function sourceLanguageFor(text, context, pageLanguage, savedSource) {
  if (text.trim().split(/\s+/).length > 2) return 'auto'
  if (context?.sentence) {
    try {
      const { isReliable, languages } = await chrome.i18n.detectLanguage(context.sentence)
      if (isReliable && languages?.[0]) return googleLanguage(languages[0].language)
    } catch (error) {
      console.warn('Language detection failed:', error)
    }
  }
  // a saved word keeps the language it was saved in, which the reader may have corrected
  if (savedSource && savedSource !== 'auto') return savedSource
  return googleLanguage(pageLanguage)
}

// DeepL's translation when the user chose it, merged with Google's dictionary details;
// if either one fails, the other's answer is used alone
async function translateText(text, guessed = 'auto', { retry = true, googleOnly = false } = {}) {
  const settings = await chrome.storage.local.get([
    'targetLanguage',
    'translationEngine',
    'deeplKey',
    'deeplTargets',
    'deeplFailure',
  ])
  const target = settings.targetLanguage || languageFor(chrome.i18n.getUILanguage())
  // readers don't look up words in the language they translate into, so that guess is wrong
  const source = retry && guessed === target ? 'auto' : guessed
  const google = retry
    ? translateWithGoogle(text, target, source)
    : translateSelection(text, target, source)
  // handled below; this stops a fast failure being logged as unhandled meanwhile
  google.catch(() => {})

  const deeplLanguage =
    settings.translationEngine === 'deepl' && settings.deeplKey
      ? deeplTarget(target, settings.deeplTargets ?? [])
      : null
  if (!deeplLanguage || googleOnly) return google
  // Settings says why DeepL isn't being used, until it works again
  const deeplFailed = (code, status) =>
    chrome.storage.local.set({ deeplFailure: { code, status, at: Date.now() } })
  if (!(await chrome.permissions.contains({ origins: deeplOrigins }))) {
    await deeplFailed('deeplPermission')
    return google
  }

  const [fromGoogle, fromDeepL] = await Promise.allSettled([
    google,
    deeplTranslate(
      text,
      deeplLanguage,
      settings.deeplKey,
      retry ? undefined : source.split('-')[0].toUpperCase(),
    ),
  ])
  if (fromDeepL.status === 'rejected') {
    console.warn('DeepL failed, using Google:', fromDeepL.reason)
    await deeplFailed(fromDeepL.reason?.code ?? 'deeplError', fromDeepL.reason?.status)
    if (fromGoogle.status === 'rejected') throw fromGoogle.reason
    return fromGoogle.value
  }
  if (settings.deeplFailure) await chrome.storage.local.remove('deeplFailure')
  const base = fromGoogle.status === 'fulfilled' ? fromGoogle.value.result : {}
  return {
    target,
    result: {
      ...base,
      // keep Google's pronunciation entry, replace its translation
      sentences: [
        { trans: fromDeepL.value.text, orig: text },
        ...(base.sentences ?? []).filter((sentence) => sentence.src_translit),
      ],
      src: base.src ?? fromDeepL.value.source,
      engine: 'deepl',
    },
  }
}

const listsMeaning = (translation, meaning) =>
  translation.dict?.some((entry) => entry.terms?.includes(meaning)) ?? false

const unchanged = (text, result) =>
  parseResult(result).trans?.trim().toLowerCase() === text.trim().toLowerCase()

// A guessed language can be wrong, as for an English word in a Vietnamese lesson; Google
// then returns the word unchanged, so ask again with Google's own detection.
async function translateWithGoogle(text, target, source) {
  const first = await translateSelection(text, target, source)
  if (source === 'auto' || !unchanged(text, first.result)) return first
  try {
    const detected = await translateSelection(text, target, 'auto')
    return unchanged(text, detected.result) ? first : detected
  } catch {
    return first
  }
}

async function translateSelection(text, target, source = 'auto') {
  if (!text) {
    throw new Error('No text provided for translation.')
  }
  if (text.length > maxLength) {
    throw new Error(`Text exceeds maximum length of ${maxLength} characters.`)
  }

  let response
  try {
    response = await fetch(
      `https://translate.google.com/translate_a/single?q=${encodeURIComponent(text)}&sl=${source}&tl=${target}&hl=${target}&client=it&otf=2&dj=1&ie=UTF-8&oe=UTF-8&dt=t&dt=rmt&dt=bd&dt=rms&dt=qca&dt=ss&dt=md&dt=ld&dt=ex&dt=rw`,
      requestOptions,
    )
  } catch (error) {
    // fetch only rejects when the request never got a response
    throw Object.assign(new Error(`Network error: ${error.message}`), { reason: 'offline' })
  }

  if (!response.ok) {
    const reason = response.status === 429 ? 'rate-limited' : 'google'
    throw Object.assign(new Error(`HTTP error! status: ${response.status}`), { reason })
  }
  return { result: await response.json(), target }
}

async function tts(text, src = 'en-US') {
  if (!text || text.length === 0) {
    throw new Error('No text provided for TTS.')
  }

  const response = await fetch(
    `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&sl=${src}&tl=${src}&client=it`,
    requestOptions,
  )

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`)
  }
  const blob = await response.blob()
  const base64Audio = await blobToBase64(blob)
  return base64Audio
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result)
    reader.onerror = (error) => reject(error)
    reader.readAsDataURL(blob)
  })
}

// serialize writes so concurrent saves don't overwrite each other
let saveQueue = Promise.resolve()

async function saveHistory(text, translation, context = null, meaning = null) {
  if (!text || text.length === 0) {
    console.warn('No text provided for history saving.')
    return null
  }

  if (text.split(' ').length > 100) {
    console.warn('Text exceeds maximum word count for history saving.')
    return null
  }

  let saved = null
  const stored = await updateHistory((history) => {
    const result = addToHistory(history, text, translation, Date.now(), context, meaning)
    saved = result.saved
    return result.history
  })
  // only report a save that actually reached storage
  return stored ? saved : null
}

function updateHistory(update) {
  saveQueue = saveQueue
    .then(async () => {
      const { history = [] } = await chrome.storage.local.get(['history'])
      await chrome.storage.local.set({ history: update(history) })
      return true
    })
    .catch((error) => {
      console.error('Error saving history:', error)
      return false
    })
  return saveQueue
}

// words due, or with a daily goal only as many as are left to reach it
async function updateBadge() {
  const now = Date.now()
  const {
    history = [],
    newPerDay,
    dailyGoal,
    reviewLog = {},
  } = await chrome.storage.local.get(['history', 'newPerDay', 'dailyGoal', 'reviewLog'])
  const due = Math.min(
    dueItems(history, now, newPerDay).length,
    goalLeft(dailyGoal, reviewLog, now),
  )
  await chrome.action.setBadgeBackgroundColor({ color: '#4f46e5' })
  // Chrome otherwise picks its own text color
  await chrome.action.setBadgeTextColor?.({ color: '#ffffff' })
  await chrome.action.setBadgeText({ text: due > 0 ? String(Math.min(due, 999)) : '' })
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === 'local' &&
    (changes.history || changes.newPerDay || changes.dailyGoal || changes.reviewLog)
  )
    updateBadge()
})
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'badge') updateBadge()
  if (alarm.name === 'pending') return lookUpPending({ force: true })
})
chrome.alarms.create('pending', { periodInMinutes: 30 })
chrome.alarms.create('badge', { periodInMinutes: 30 })
chrome.runtime.onStartup.addListener(updateBadge)
chrome.runtime.onStartup.addListener(() => lookUpPending({ force: true }))
updateBadge()

// words saved for later, in order, a pause apart so a long list doesn't flood Google. A failure,
// such as Google refusing too many requests, stops the run and pauses lookups for a while;
// the half-hourly alarm tries again. The list is read again after each word, so words added
// meanwhile are looked up in the same run.
const lookupPause = 1500
const pauseAfterFailure = 10 * 60e3
let lookingUp = null
let pausedUntil = 0
function lookUpPending({ force = false } = {}) {
  if (!force && Date.now() < pausedUntil) return Promise.resolve()
  lookingUp ??= (async () => {
    try {
      for (let first = true; ; first = false) {
        const { pendingLookups = [] } = await chrome.storage.local.get(['pendingLookups'])
        if (pendingLookups.length === 0) return
        if (!first) await new Promise((resolve) => setTimeout(resolve, lookupPause))
        const { text, context, meaning, source: listSource } = pendingLookups[0]
        try {
          const source = listSource ?? (await sourceLanguageFor(text, context, undefined))
          // the reader's DeepL quota is kept for their own lookups
          const { result } = await translateText(text, source, { googleOnly: true })
          // a meaning given with the word makes it worth keeping even when left untranslated
          if (meaning || !unchanged(text, result)) {
            await saveHistory(text, parseResult(result), context, meaning)
          } else {
            // Words lists it, so the reader can add it by hand with a meaning
            const { skippedLookups = [] } = await chrome.storage.local.get(['skippedLookups'])
            if (!skippedLookups.some((skipped) => sameWord(skipped, text))) {
              await chrome.storage.local.set({ skippedLookups: [...skippedLookups, text] })
            }
          }
        } catch {
          pausedUntil = Date.now() + pauseAfterFailure
          return
        }
        pausedUntil = 0
        const { pendingLookups: left = [] } = await chrome.storage.local.get(['pendingLookups'])
        await chrome.storage.local.set({
          pendingLookups: left.filter((item) => !sameWord(item.text, text)),
        })
      }
    } finally {
      lookingUp = null
    }
  })()
  return lookingUp
}
async function listLanguage(texts) {
  try {
    const { isReliable, languages } = await chrome.i18n.detectLanguage(texts.join(', '))
    return isReliable && languages?.[0] ? googleLanguage(languages[0].language) : null
  } catch {
    return null
  }
}
