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
  autoSpeak: false,
  newPerDay: defaultNewPerDay,
  tutorialSeen: false,
  reviewLog: {},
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

const lastReview = (item) => item?.srs?.last ?? -Infinity

// merge imported words: add new ones, and for words on both sides keep the
// schedule that was reviewed most recently (another browser may be ahead)
export async function importHistory(imported, newPerDay) {
  const counts = { added: 0, updated: 0, unchanged: 0 }
  await updateHistory((history) => {
    const merged = [...history]
    for (const item of imported) {
      if (!item?.text || !item.translation) continue
      const index = merged.findIndex((other) => sameWord(other.text, item.text))
      if (index === -1) {
        merged.push(item)
        counts.added++
      } else if (lastReview(item) > lastReview(merged[index])) {
        merged[index] = { ...merged[index], srs: item.srs }
        counts.updated++
      } else {
        counts.unchanged++
      }
    }
    return migrateHistory(merged, Date.now(), newPerDay)
  })
  return counts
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
