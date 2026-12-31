import { useEffect, useState } from 'react'
import { languageFor } from '../data/languages'
import { sameWord } from '../utils/history'
import { addReview } from '../utils/stats'
import { defaultNewPerDay, migrateHistory } from '../utils/srs'

export const defaults = {
  history: [],
  targetLanguage: languageFor(navigator.language),
  voice: 'google',
  translationEngine: 'google',
  deeplKey: '',
  deeplTargets: [],
  deeplUsage: null,
  deeplFailure: null,
  autoSpeak: false,
  newPerDay: defaultNewPerDay,
  tutorialSeen: false,
  reviewLog: {},
  dailyGoal: 0,
  lastBackup: null,
  backupSnoozed: null,
  pendingLookups: [],
  skippedLookups: [],
}

const keys = Object.keys(defaults)

// live view of extension storage, including writes from the background
export function useStorage() {
  const [state, setState] = useState(null)

  useEffect(() => {
    chrome.storage.local.get(keys, (result) => setState({ ...defaults, ...result }))

    function handleChange(changes, area) {
      if (area !== 'local') return
      setState((prev) => {
        const next = { ...prev }
        for (const [key, { newValue }] of Object.entries(changes)) {
          if (key in defaults) next[key] = newValue ?? defaults[key]
        }
        return next
      })
    }

    chrome.storage.onChanged.addListener(handleChange)
    return () => chrome.storage.onChanged.removeListener(handleChange)
  }, [])

  return state
}

export function setSetting(key, value) {
  return chrome.storage.local.set({ [key]: value })
}

// always edit the stored list, never a page's possibly stale copy
export async function updateHistory(update) {
  const { history = [] } = await chrome.storage.local.get(['history'])
  await chrome.storage.local.set({ history: update(history) })
}

const isSameItem = (a, b) => a.timestamp === b.timestamp && a.text === b.text

export function deleteItem(item) {
  return deleteItems([item])
}

export function deleteItems(items) {
  return updateHistory((history) =>
    history.filter((other) => !items.some((item) => isSameItem(other, item))),
  )
}

// the reader's own meaning for a word; an empty one goes back to Google's translation
export function setMeaning(text, meaning) {
  return updateHistory((history) =>
    history.map((item) => {
      if (!sameWord(item.text, text)) return item
      const { meaning: previous, ...rest } = item
      return meaning ? { ...rest, meaning } : rest
    }),
  )
}

export function restoreItem(item) {
  return restoreItems([item])
}

export function restoreItems(items) {
  return updateHistory((history) =>
    items.reduce((list, item) => {
      if (list.some((other) => sameWord(other.text, item.text))) return list
      // history is newest first, so restore each item by its timestamp
      const index = list.findIndex((other) => other.timestamp < item.timestamp)
      return index === -1 ? [...list, item] : list.toSpliced(index, 0, item)
    }, history),
  )
}

export function updateCard(item, srs) {
  return updateHistory((history) =>
    history.map((other) => (isSameItem(other, item) ? { ...other, srs } : other)),
  )
}

// new words waiting for their first review become due now, as on the day they were saved
export function startNewCards(items, now = Date.now()) {
  return updateHistory((history) =>
    history.map((other) =>
      items.some((item) => isSameItem(other, item))
        ? { ...other, srs: { ...other.srs, due: now } }
        : other,
    ),
  )
}

const lastReview = (item) => item?.srs?.last ?? -Infinity

// Merge imported words. Your own export from another browser keeps its progress, and for
// words on both sides the more recently reviewed schedule wins. Someone else's list comes
// in asNew: words you already have are skipped and the rest start as new cards.
// Returns counts plus what undoImport needs.
export async function importHistory(imported, newPerDay, { asNew = false } = {}) {
  const counts = { added: 0, updated: 0, unchanged: 0 }
  const undo = { added: [], previous: [] }
  const now = Date.now()
  await updateHistory((history) => {
    const merged = [...history]
    // "Haus", "haus" and "HAUS" in one file are one word
    const seen = new Set()
    for (const item of imported) {
      if (!item?.text || !item.translation) continue
      if (seen.has(item.text.toLowerCase())) continue
      seen.add(item.text.toLowerCase())
      const index = merged.findIndex((other) => sameWord(other.text, item.text))
      if (index === -1) {
        const fresh = { ...item, timestamp: now }
        delete fresh.srs
        merged.push(asNew ? fresh : item)
        undo.added.push(item.text)
        counts.added++
      } else if (!asNew && lastReview(item) > lastReview(merged[index])) {
        undo.previous.push({ text: merged[index].text, srs: merged[index].srs })
        merged[index] = { ...merged[index], srs: item.srs }
        counts.updated++
      } else {
        counts.unchanged++
      }
    }
    return migrateHistory(merged, now, newPerDay)
  })
  return { ...counts, undo }
}

// reverses an import, keeping anything saved since
export function undoImport({ added, previous }) {
  return updateHistory((history) =>
    history
      .filter((item) => !added.some((text) => sameWord(text, item.text)))
      .map((item) => {
        const before = previous.find((entry) => sameWord(entry.text, item.text))
        return before ? { ...item, srs: before.srs } : item
      }),
  )
}

export function resetProgress(newPerDay) {
  return updateHistory((history) =>
    migrateHistory(
      history.map(({ srs, ...item }) => item),
      Date.now(),
      newPerDay,
    ),
  )
}

// counts a review on the day it happened; undo passes the original time with -1
export async function recordReview(delta = 1, at = Date.now()) {
  const { reviewLog = {} } = await chrome.storage.local.get(['reviewLog'])
  await chrome.storage.local.set({ reviewLog: addReview(reviewLog, at, delta) })
}
