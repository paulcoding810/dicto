import { useEffect, useState } from 'react'
import { languageFor } from '../data/languages'
import { sameWord } from '../utils/history'
import { defaultNewPerDay, migrateHistory } from '../utils/srs'

export const defaults = {
  history: [],
  targetLanguage: languageFor(navigator.language),
  voice: 'google',
  autoSpeak: false,
  newPerDay: defaultNewPerDay,
  tutorialSeen: false,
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
  return updateHistory((history) => history.filter((other) => !isSameItem(other, item)))
}

export function restoreItem(item) {
  return updateHistory((history) => {
    if (history.some((other) => sameWord(other.text, item.text))) return history
    // history is newest first, so restore the item by its timestamp
    const index = history.findIndex((other) => other.timestamp < item.timestamp)
    return index === -1 ? [...history, item] : history.toSpliced(index, 0, item)
  })
}

export function updateCard(item, srs) {
  return updateHistory((history) =>
    history.map((other) => (isSameItem(other, item) ? { ...other, srs } : other)),
  )
}

// merge imported words, skipping ones already saved
export function importHistory(imported, newPerDay) {
  return updateHistory((history) => {
    const known = new Set(history.map((item) => item.text.toLowerCase()))
    const fresh = imported.filter(
      (item) => item?.text && item.translation && !known.has(item.text.toLowerCase()),
    )
    return migrateHistory([...history, ...fresh], Date.now(), newPerDay)
  })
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
