import { useEffect, useMemo, useRef, useState } from 'react'
import DictoPopup, { SpeakerButton } from '../contentScript/DictoPopup'
import { failureMessages } from '../contentScript/messages'
import { languageName, languageOf } from '../data/languages'
import { cleanSelection } from '../utils/text'
import { parseResult } from '../utils/translate'
import { formatDuration, status } from '../utils/srs'
import { contextsOf } from '../utils/history'
import Context from './Context'
import { deleteItems, importHistory, restoreItems, undoImport } from './storage'

const filters = ['all', 'new', 'learning', 'mature']
const sorts = {
  recent: (a, b) => b.timestamp - a.timestamp,
  due: (a, b) => (a.srs?.due ?? Infinity) - (b.srs?.due ?? Infinity),
  az: (a, b) => a.text.localeCompare(b.text),
}

const statusStyles = {
  new: 'bg-accent-soft text-accent',
  learning: 'bg-hard/15 text-hard',
  mature: 'bg-good/15 text-good',
}

const control =
  'rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none'

function dueLabel(srs, now) {
  if (!srs) return ''
  return srs.due <= now ? 'Due now' : `in ${formatDuration(srs.due - now)}`
}

const keyOf = (item) => `${item.timestamp}-${item.text}`

const checkbox = 'h-4 w-4 shrink-0 cursor-pointer accent-[rgb(var(--accent))]'

function WordRow({ item, now, selected, onSelect, onDelete, showLanguage }) {
  const [open, setOpen] = useState(false)
  const itemStatus = item.srs ? status(item.srs) : 'new'

  return (
    <li className="group rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-3 px-4 py-3">
        <input
          type="checkbox"
          className={checkbox}
          checked={selected}
          onChange={() => onSelect(item)}
          aria-label={`Select ${item.text}`}
        />
        <button
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{item.text}</span>
            <span className="block truncate text-sm text-muted">{item.translation?.trans}</span>
          </span>
          {showLanguage && (
            <span
              className="hidden text-[11px] font-semibold uppercase text-muted sm:inline"
              title={languageName(languageOf(item))}
            >
              {languageOf(item)}
            </span>
          )}
          <span
            className={`hidden rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize sm:inline ${statusStyles[itemStatus]}`}
          >
            {itemStatus}
          </span>
          <span className="w-16 shrink-0 text-right text-xs text-muted">
            {dueLabel(item.srs, now)}
          </span>
        </button>
        <SpeakerButton text={item.translation?.orig || item.text} lang={item.translation?.src} />
        <button
          className="rounded-md px-2 py-1 text-sm text-muted hover:bg-again/10 hover:text-again"
          onClick={() => onDelete(item)}
          title="Delete"
          aria-label={`Delete ${item.text}`}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="border-t border-line px-4 py-4">
          <DictoPopup {...item.translation} variant="card" />
          {contextsOf(item).map((context, index) => (
            <Context key={index} context={context} word={item.text} className="mt-4 text-sm" />
          ))}
        </div>
      )}
    </li>
  )
}

export default function WordsTab({ history, newPerDay }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('recent')
  const [language, setLanguage] = useState('all')
  const [selected, setSelected] = useState(() => new Set())
  const [message, setMessage] = useState(null)
  const [pendingImport, setPendingImport] = useState(null)
  const [newWord, setNewWord] = useState('')
  const [adding, setAdding] = useState(false)
  // everything deleted while the current message is showing, so one Undo restores it all
  const deleted = useRef([])
  const undoTimer = useRef(null)
  const fileInput = useRef(null)
  const now = Date.now()

  const counts = useMemo(() => {
    const result = { all: history.length, new: 0, learning: 0, mature: 0 }
    history.forEach((item) => result[item.srs ? status(item.srs) : 'new']++)
    return result
  }, [history])

  // languages in the list, most words first
  const languages = useMemo(() => {
    const totals = {}
    history.forEach((item) => (totals[languageOf(item)] = (totals[languageOf(item)] ?? 0) + 1))
    return Object.entries(totals).sort(
      ([a, x], [b, y]) => y - x || languageName(a).localeCompare(languageName(b)),
    )
  }, [history])
  const multilingual = languages.length > 1
  // a filter on a language that has no words left falls back to all languages
  const shownLanguage =
    multilingual && languages.some(([code]) => code === language) ? language : 'all'
  useEffect(() => {
    if (shownLanguage !== language) setLanguage(shownLanguage)
  }, [shownLanguage, language])

  const words = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return history
      .filter((item) => filter === 'all' || (item.srs ? status(item.srs) : 'new') === filter)
      .filter((item) => shownLanguage === 'all' || languageOf(item) === shownLanguage)
      .filter(
        (item) =>
          !needle ||
          item.text.toLowerCase().includes(needle) ||
          item.translation?.trans?.toLowerCase().includes(needle),
      )
      .sort(sorts[sort])
  }, [history, query, filter, sort, shownLanguage])

  // a message from a delete keeps collecting deletes; any other message starts over
  const notify = (next) => {
    if (!next.deletes) deleted.current = []
    setMessage(next)
    clearTimeout(undoTimer.current)
    undoTimer.current = setTimeout(() => {
      deleted.current = []
      setMessage(null)
    }, 5000)
  }

  const selectedWords = words.filter((item) => selected.has(keyOf(item)))
  const allShownSelected = words.length > 0 && selectedWords.length === words.length

  const toggle = (item) =>
    setSelected((previous) => {
      const next = new Set(previous)
      next.has(keyOf(item)) ? next.delete(keyOf(item)) : next.add(keyOf(item))
      return next
    })

  const toggleAll = () => setSelected(allShownSelected ? new Set() : new Set(words.map(keyOf)))

  const handleDelete = async (items) => {
    await deleteItems(items)
    deleted.current = [...deleted.current, ...items]
    setSelected((previous) => {
      const next = new Set(previous)
      items.forEach((item) => next.delete(keyOf(item)))
      return next
    })
    const count = deleted.current.length
    notify({
      text: count === 1 ? `Deleted “${items[0].text}”` : `Deleted ${count} words`,
      deletes: true,
      onUndo: handleUndo,
    })
  }

  const handleUndo = async () => {
    const items = deleted.current
    deleted.current = []
    setMessage(null)
    await restoreItems(items)
  }

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(history, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `dicto-words-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  // a word met outside the browser, such as in a book or a podcast
  const addWord = async (event) => {
    event.preventDefault()
    const text = cleanSelection(newWord)
    if (!text) return
    setAdding(true)
    const response = await new Promise((resolve) =>
      chrome.runtime.sendMessage(
        { type: 'translate', text, shouldSave: true, context: null },
        resolve,
      ),
    )
    setAdding(false)
    if (!response?.success) {
      notify({ text: failureMessages[response?.reason] ?? `Couldn't add “${text}”` })
      return
    }
    setNewWord('')
    const { trans } = parseResult(response.result)
    if (!response.saved?.isNew) {
      notify({ text: `“${text}” is already in your words` })
      return
    }
    notify({
      text: `Added “${text}” · ${trans}`,
      onUndo: async () => {
        setMessage(null)
        await new Promise((resolve) =>
          chrome.runtime.sendMessage({ type: 'unsave', text }, resolve),
        )
      },
    })
  }

  // a file is either your own export from another browser or someone else's word list
  const handleImport = async (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    try {
      const items = JSON.parse(await file.text())
      if (!Array.isArray(items)) throw new Error('not a list')
      setPendingImport({ name: file.name, items })
    } catch {
      notify({ text: "That file isn't a Dicto export" })
    }
  }

  const finishImport = async (asNew) => {
    const { items } = pendingImport
    setPendingImport(null)
    const { added, updated, unchanged, undo } = await importHistory(items, newPerDay, { asNew })
    notify({
      text: asNew
        ? `Added ${added} new words · ${unchanged} already in your list`
        : `Imported: ${added} new · ${updated} updated · ${unchanged} unchanged`,
      onUndo: async () => {
        setMessage(null)
        await undoImport(undo)
      },
    })
  }

  return (
    <section className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          className={`${control} w-full min-w-0 sm:w-auto sm:flex-1`}
          placeholder="Search words or translations"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search"
        />
        {multilingual && (
          <select
            className={control}
            value={shownLanguage}
            onChange={(e) => setLanguage(e.target.value)}
            aria-label="Language"
          >
            <option value="all">All languages</option>
            {languages.map(([code, total]) => (
              <option key={code} value={code}>
                {languageName(code)} ({total})
              </option>
            ))}
          </select>
        )}
        <select
          className={control}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          aria-label="Sort"
        >
          <option value="recent">Recent</option>
          <option value="due">Next review</option>
          <option value="az">A–Z</option>
        </select>
        <button className={`${control} hover:bg-surface-2`} onClick={handleExport}>
          Export
        </button>
        <button
          className={`${control} hover:bg-surface-2`}
          onClick={() => fileInput.current.click()}
        >
          Import
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={handleImport}
        />
      </div>

      <form className="mt-3 flex gap-2" onSubmit={addWord}>
        <input
          className={`${control} min-w-0 flex-1`}
          placeholder="Add a word you met elsewhere"
          value={newWord}
          onChange={(e) => setNewWord(e.target.value)}
          aria-label="Add a word"
        />
        <button
          type="submit"
          className={`${control} hover:bg-surface-2`}
          disabled={adding || !newWord.trim()}
        >
          {adding ? 'Adding…' : 'Add'}
        </button>
      </form>

      {pendingImport && (
        <div className="mt-3 rounded-xl border border-line bg-surface p-4 text-sm" role="dialog">
          <p className="font-medium">
            Import “{pendingImport.name}” ({pendingImport.items.length} words) as:
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="rounded-lg bg-accent px-3 py-2 font-medium text-surface hover:opacity-90"
              onClick={() => finishImport(false)}
            >
              My own words
            </button>
            <button
              className="rounded-lg border border-line px-3 py-2 font-medium hover:bg-surface-2"
              onClick={() => finishImport(true)}
            >
              New words to learn
            </button>
            <button
              className="px-3 py-2 text-muted hover:text-ink"
              onClick={() => setPendingImport(null)}
            >
              Cancel
            </button>
          </div>
          <p className="mt-2 text-muted">
            My own words: an export from your other browser; keeps its review progress. New words to
            learn: someone else's list; you start them fresh and keep your own progress.
          </p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Filter by status">
        {filters.map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={filter === name}
            className={`rounded-full px-3 py-1 text-sm capitalize ${
              filter === name
                ? 'bg-ink text-surface'
                : 'border border-line bg-surface text-muted hover:text-ink'
            }`}
            onClick={() => setFilter(name)}
          >
            {name} <span className="font-normal">{counts[name]}</span>
          </button>
        ))}
      </div>

      {words.length > 0 ? (
        <>
          <div className="mt-4 flex h-8 items-center gap-3 px-4 text-sm text-muted">
            <input
              type="checkbox"
              className={checkbox}
              checked={allShownSelected}
              onChange={toggleAll}
              aria-label="Select all shown words"
            />
            {selectedWords.length > 0 ? (
              <>
                <span>{selectedWords.length} selected</span>
                <button
                  className="rounded-md px-2 py-1 font-medium text-again hover:bg-again/10"
                  onClick={() => handleDelete(selectedWords)}
                >
                  Delete {selectedWords.length}
                </button>
                <button className="hover:text-ink" onClick={() => setSelected(new Set())}>
                  Clear
                </button>
              </>
            ) : (
              <span>Select all</span>
            )}
          </div>
          <ul className="mt-1 space-y-2">
            {words.map((item) => (
              <WordRow
                key={keyOf(item)}
                item={item}
                now={now}
                selected={selected.has(keyOf(item))}
                onSelect={toggle}
                onDelete={(one) => handleDelete([one])}
                showLanguage={multilingual}
              />
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-16 text-center text-muted">
          {history.length
            ? 'No words match.'
            : 'No words yet. Select a word on any page and press Shift twice.'}
        </p>
      )}

      {message && (
        <div
          className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-4 rounded-lg bg-ink px-4 py-3 text-sm text-surface shadow-pop"
          role="status"
        >
          <span>{message.text}</span>
          {message.onUndo && (
            <button
              className="font-semibold text-accent-soft hover:underline"
              onClick={message.onUndo}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </section>
  )
}
