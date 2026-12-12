import { useMemo, useRef, useState } from 'react'
import DictoPopup, { SpeakerButton } from '../contentScript/DictoPopup'
import { formatDuration, status } from '../utils/srs'
import { deleteItem, importHistory, restoreItem } from './storage'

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

function WordRow({ item, now, onDelete }) {
  const [open, setOpen] = useState(false)
  const itemStatus = item.srs ? status(item.srs) : 'new'

  return (
    <li className="group rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{item.text}</span>
            <span className="block truncate text-sm text-muted">{item.translation?.trans}</span>
          </span>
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
          className="rounded-md px-2 py-1 text-sm text-muted opacity-40 hover:bg-again/10 hover:text-again focus:opacity-100 group-hover:opacity-100"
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
        </div>
      )}
    </li>
  )
}

export default function WordsTab({ history, newPerDay }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('recent')
  const [deleted, setDeleted] = useState(null)
  const [message, setMessage] = useState(null)
  const undoTimer = useRef(null)
  const fileInput = useRef(null)
  const now = Date.now()

  const counts = useMemo(() => {
    const result = { all: history.length, new: 0, learning: 0, mature: 0 }
    history.forEach((item) => result[item.srs ? status(item.srs) : 'new']++)
    return result
  }, [history])

  const words = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return history
      .filter((item) => filter === 'all' || (item.srs ? status(item.srs) : 'new') === filter)
      .filter(
        (item) =>
          !needle ||
          item.text.toLowerCase().includes(needle) ||
          item.translation?.trans?.toLowerCase().includes(needle),
      )
      .sort(sorts[sort])
  }, [history, query, filter, sort])

  const notify = (next) => {
    setMessage(next)
    clearTimeout(undoTimer.current)
    undoTimer.current = setTimeout(() => setMessage(null), 5000)
  }

  const handleDelete = async (item) => {
    await deleteItem(item)
    setDeleted(item)
    notify({ text: `Deleted “${item.text}”`, undo: true })
  }

  const handleUndo = async () => {
    const item = deleted
    setDeleted(null)
    setMessage(null)
    await restoreItem(item)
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

  const handleImport = async (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    try {
      const imported = JSON.parse(await file.text())
      if (!Array.isArray(imported)) throw new Error('not a list')
      const before = history.length
      await importHistory(imported, newPerDay)
      const { history: after = [] } = await chrome.storage.local.get(['history'])
      notify({ text: `Imported ${after.length - before} new words` })
    } catch {
      notify({ text: "That file isn't a Dicto export" })
    }
  }

  return (
    <section className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          className={`${control} min-w-0 flex-1`}
          placeholder="Search words or translations"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search"
        />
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
            {name} <span className="opacity-60">{counts[name]}</span>
          </button>
        ))}
      </div>

      {words.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {words.map((item) => (
            <WordRow
              key={`${item.timestamp}-${item.text}`}
              item={item}
              now={now}
              onDelete={handleDelete}
            />
          ))}
        </ul>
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
          {message.undo && deleted && (
            <button className="font-semibold text-accent-soft hover:underline" onClick={handleUndo}>
              Undo
            </button>
          )}
        </div>
      )}
    </section>
  )
}
