import { t, tp } from '../i18n'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import DictoPopup, { SpeakerButton } from '../contentScript/DictoPopup'
import { failureMessage } from '../contentScript/messages'
import { googleLanguage, languageName, languageOf, languageOptions } from '../data/languages'
import { cleanSelection, forSearch } from '../utils/text'
import { readWordFile } from '../utils/wordFile'
import { parseResult } from '../utils/translate'
import { formatDuration, status } from '../utils/srs'
import { contextsOf } from '../utils/history'
import Context from './Context'
import {
  deleteItems,
  importHistory,
  restoreItems,
  setMeaning,
  setSetting,
  undoImport,
} from './storage'

const filters = ['all', 'new', 'learning', 'mature', 'forgotten']
// words forgotten this often deserve a closer look
const oftenForgotten = (item) => (item.srs?.lapses ?? 0) >= 3
const sorts = {
  recent: (a, b) => b.timestamp - a.timestamp,
  due: (a, b) => (a.srs?.due ?? Infinity) - (b.srs?.due ?? Infinity),
  az: (a, b) => a.text.localeCompare(b.text),
}

const statusLabels = {
  all: 'statusAll',
  new: 'statusNew',
  learning: 'statusLearning',
  mature: 'statusMature',
  forgotten: 'statusForgotten',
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
  return srs.due <= now ? t('dueNow') : t('dueIn', formatDuration(srs.due - now))
}

const pageSize = 100

// a long list of words, cut short after the first few
const listed = (texts) => texts.slice(0, 10).join(', ') + (texts.length > 10 ? ', …' : '')

// the language most saved words are in, or null
function mostSavedLanguage(history) {
  const totals = {}
  for (const item of history) totals[languageOf(item)] = (totals[languageOf(item)] ?? 0) + 1
  delete totals.unknown
  return Object.entries(totals).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

const keyOf = (item) => `${item.timestamp}-${item.text}`

const checkbox = 'h-4 w-4 shrink-0 cursor-pointer accent-[rgb(var(--accent))]'

// a word saved in the wrong language is translated again from the right one, keeping its progress
function LanguageSelect({ item }) {
  const options = useMemo(() => languageOptions(), [])
  const current = item.translation?.src
  return (
    <label className="mt-4 flex items-center gap-2 text-sm text-muted">
      {t('wordLanguage')}
      <select
        className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink focus:border-accent focus:outline-none"
        aria-label={t('wordLanguage')}
        value={current ?? ''}
        onChange={(e) =>
          chrome.runtime.sendMessage(
            { type: 'retranslate', text: item.text, source: e.target.value },
            () => {},
          )
        }
      >
        {!options.some(([code]) => code === current) && (
          <option value={current ?? ''}>{current}</option>
        )}
        {options.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

function MeaningForm({ item }) {
  const [value, setValue] = useState(item.meaning ?? '')
  return (
    <form
      className="mt-4 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        setMeaning(item.text, value.trim())
      }}
    >
      <input
        className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm focus:border-accent focus:outline-none"
        aria-label={t('yourMeaning')}
        placeholder={t('yourMeaningPlaceholder')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button
        type="submit"
        className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:bg-surface-2"
      >
        {t('saveMeaning')}
      </button>
    </form>
  )
}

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
          aria-label={t('selectWord', item.text)}
        />
        <button
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          <svg
            data-chevron
            viewBox="0 0 24 24"
            className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold" dir="auto">
              {item.text}
            </span>
            <span className="block truncate text-sm text-muted" dir="auto">
              {item.meaning ?? item.translation?.trans}
            </span>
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
            className={`hidden rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline ${statusStyles[itemStatus]}`}
          >
            {t(statusLabels[itemStatus])}
          </span>
          {oftenForgotten(item) && (
            <span className="shrink-0 text-xs font-medium text-again">
              {t('forgottenTimes', item.srs.lapses)}
            </span>
          )}
          <span className="w-16 shrink-0 text-right text-xs text-muted">
            {dueLabel(item.srs, now)}
          </span>
        </button>
        <SpeakerButton text={item.translation?.orig || item.text} lang={item.translation?.src} />
        <button
          className="rounded-md px-2 py-1 text-sm text-muted hover:bg-again/10 hover:text-again"
          onClick={() => onDelete(item)}
          title={t('deleteTitle')}
          aria-label={t('deleteWord', item.text)}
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
          <DictoPopup
            key={item.meaning ?? ''}
            {...item.translation}
            text={item.text}
            meaning={item.meaning}
            variant="card"
          />
          <LanguageSelect item={item} />
          <MeaningForm key={item.meaning ?? ''} item={item} />
          {contextsOf(item).map((context, index) => (
            <Context key={index} context={context} word={item.text} className="mt-4 text-sm" />
          ))}
        </div>
      )}
    </li>
  )
}

const month = 30 * 864e5

export default function WordsTab({
  history,
  newPerDay,
  lastBackup,
  backupSnoozed,
  pendingLookups = [],
  skippedLookups = [],
}) {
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
    const result = { all: history.length, new: 0, learning: 0, mature: 0, forgotten: 0 }
    history.forEach((item) => {
      result[item.srs ? status(item.srs) : 'new']++
      if (oftenForgotten(item)) result.forgotten++
    })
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

  // typing stays quick while a long list is filtered behind it
  const search = useDeferredValue(query)
  const words = useMemo(() => {
    const needle = forSearch(search.trim())
    return history
      .filter((item) =>
        filter === 'forgotten'
          ? oftenForgotten(item)
          : filter === 'all' || (item.srs ? status(item.srs) : 'new') === filter,
      )
      .filter((item) => shownLanguage === 'all' || languageOf(item) === shownLanguage)
      .filter(
        (item) =>
          !needle ||
          [item.text, item.translation?.trans, item.meaning].some((field) =>
            forSearch(field).includes(needle),
          ),
      )
      .sort(filter === 'forgotten' ? (a, b) => b.srs.lapses - a.srs.lapses : sorts[sort])
  }, [history, search, filter, sort, shownLanguage])

  // a long list is drawn a page at a time
  const [shownCount, setShownCount] = useState(pageSize)
  useEffect(() => setShownCount(pageSize), [search, filter, sort, shownLanguage])
  const left = words.length - shownCount

  // a message from a delete keeps collecting deletes; any other message starts over
  // the message goes after a few seconds, but never while the reader is pointing at or
  // tabbed into it
  const hideLater = () => {
    clearTimeout(undoTimer.current)
    undoTimer.current = setTimeout(() => {
      deleted.current = []
      setMessage(null)
    }, 5000)
  }
  const notify = (next) => {
    if (!next.deletes) deleted.current = []
    setMessage(next)
    hideLater()
  }
  const holdMessage = () => clearTimeout(undoTimer.current)

  // deleting many words at once is confirmed first
  const [confirmDelete, setConfirmDelete] = useState(false)
  const deleteSelected = () => {
    if (selectedWords.length > 20 && !confirmDelete) return setConfirmDelete(true)
    setConfirmDelete(false)
    handleDelete(selectedWords)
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
      text: count === 1 ? t('deletedWord', items[0].text) : tp('deletedWords', count),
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
    setSetting('lastBackup', Date.now())
  }

  // everything lives in this browser's storage, so a big list without a recent copy is at risk
  const needsBackup =
    history.length >= 50 &&
    !(lastBackup > Date.now() - month) &&
    !(backupSnoozed > Date.now() - month)

  // a word met outside the browser, such as in a book or a podcast
  const addWord = (event) => {
    event.preventDefault()
    addText(newWord, { fromBox: true })
  }
  const addText = async (typed, { fromBox = false } = {}) => {
    const text = cleanSelection(typed)
    if (!text) return
    setAdding(true)
    const response = await new Promise((resolve) =>
      chrome.runtime.sendMessage(
        {
          type: 'translate',
          text,
          shouldSave: true,
          context: null,
          // a lone word is often taken for English; the reader's main language is a better guess
          ...(mostSavedLanguage(history) && { pageLanguage: mostSavedLanguage(history) }),
        },
        resolve,
      ),
    )
    setAdding(false)
    if (response?.untranslated) {
      notify({ text: t('addUntranslated', text) })
      return
    }
    if (!response?.success || !response.saved) {
      notify({ text: response?.reason ? failureMessage(response.reason) : t('addFailed', text) })
      return
    }
    if (fromBox) setNewWord('')
    const { trans } = parseResult(response.result)
    if (!response.saved.isNew) {
      notify({ text: t('alreadyInWords', text) })
      return
    }
    notify({
      text: t('addedWord', text, trans),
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
    const { items, words } = readWordFile(await file.text())
    if (items.length > 0) {
      setPendingImport({ name: file.name, items, words })
    } else if (words.length > 0) {
      setPendingList({ name: file.name, words, source: await guessListLanguage(words) })
    } else {
      notify({ text: t('importNothing', file.name) })
    }
  }

  // plain words are new to the reader, so they are looked up and saved in the background
  const queueWords = (words, source) =>
    chrome.runtime.sendMessage(
      { type: 'queueWords', words, ...(source && source !== 'auto' && { source }) },
      (response) => notify({ text: tp('importQueued', response?.queued ?? words.length) }),
    )

  // a plain list's language: what the detector sees in the whole list, else the language
  // most saved words are in
  const [pendingList, setPendingList] = useState(null)
  const guessListLanguage = async (words) => {
    try {
      const sample = words.map((word) => word.text).join(', ')
      const { isReliable, languages } = await chrome.i18n.detectLanguage(sample)
      if (isReliable && languages?.[0]) return googleLanguage(languages[0].language)
    } catch {
      // no detector in this browser
    }
    return mostSavedLanguage(history) ?? 'auto'
  }

  const finishImport = async (asNew) => {
    const { items, words } = pendingImport
    setPendingImport(null)
    if (words.length > 0) queueWords(words)
    const { added, updated, unchanged, undo } = await importHistory(items, newPerDay, { asNew })
    if (added + updated + unchanged === 0) {
      notify({ text: t('importNothing', pendingImport.name) })
      return
    }
    notify({
      text: asNew
        ? tp('importedNew', added, unchanged)
        : t('importedOwn', added, updated, unchanged),
      onUndo: async () => {
        setMessage(null)
        await undoImport(undo)
      },
    })
  }

  return (
    <section className="mx-auto max-w-3xl">
      {pendingLookups.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          <p className="min-w-0 flex-1 text-muted">
            {t(
              'waitingLookups',
              pendingLookups.length,
              listed(pendingLookups.map((item) => item.text)),
            )}
          </p>
          <button
            className="text-muted hover:text-ink"
            onClick={() => setSetting('pendingLookups', [])}
          >
            {t('cancel')}
          </button>
        </div>
      )}
      {skippedLookups.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          <p className="min-w-0 flex-1 text-muted">{t('skippedLookups', listed(skippedLookups))}</p>
          <button
            className="text-muted hover:text-ink"
            onClick={() => setSetting('skippedLookups', [])}
          >
            {t('dismiss')}
          </button>
        </div>
      )}
      {needsBackup && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm">
          <p className="min-w-0 flex-1">{tp('backupReminder', history.length)}</p>
          <button
            className="rounded-lg bg-accent px-3 py-1.5 font-medium text-surface hover:opacity-90"
            onClick={handleExport}
          >
            {t('backUpNow')}
          </button>
          <button
            className="text-muted hover:text-ink"
            onClick={() => setSetting('backupSnoozed', Date.now())}
          >
            {t('later')}
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          className={`${control} w-full min-w-0 sm:w-auto sm:flex-1`}
          placeholder={t('searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t('search')}
        />
        {multilingual && (
          <select
            className={control}
            value={shownLanguage}
            onChange={(e) => setLanguage(e.target.value)}
            aria-label={t('language')}
          >
            <option value="all">{t('allLanguages')}</option>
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
          aria-label={t('sort')}
        >
          <option value="recent">{t('sortRecent')}</option>
          <option value="due">{t('sortDue')}</option>
          <option value="az">{t('sortAz')}</option>
        </select>
        <button className={`${control} hover:bg-surface-2`} onClick={handleExport}>
          {t('export')}
        </button>
        <button
          className={`${control} hover:bg-surface-2`}
          onClick={() => fileInput.current.click()}
        >
          {t('import')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json,text/plain,.txt,text/csv,.csv,.tsv"
          className="hidden"
          onChange={handleImport}
        />
      </div>

      <form className="mt-3 flex gap-2" onSubmit={addWord}>
        <input
          className={`${control} min-w-0 flex-1`}
          placeholder={t('addPlaceholder')}
          value={newWord}
          onChange={(e) => setNewWord(e.target.value)}
          aria-label={t('addWordLabel')}
        />
        <button
          type="submit"
          className={`${control} hover:bg-surface-2`}
          disabled={adding || !newWord.trim()}
        >
          {adding ? t('adding') : t('add')}
        </button>
      </form>

      {pendingList && (
        <div className="mt-3 rounded-xl border border-line bg-surface p-4 text-sm" role="dialog">
          <p className="font-medium">
            {tp('importListTitle', pendingList.words.length, pendingList.name)}
          </p>
          <label className="mt-3 flex flex-wrap items-center gap-2 text-muted">
            {t('listLanguage')}
            <select
              className={control}
              aria-label={t('listLanguage')}
              value={pendingList.source}
              onChange={(e) => setPendingList({ ...pendingList, source: e.target.value })}
            >
              <option value="auto">{t('detectAutomatically')}</option>
              {languageOptions().map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="rounded-lg bg-accent px-3 py-2 font-medium text-surface hover:opacity-90"
              onClick={() => {
                queueWords(pendingList.words, pendingList.source)
                setPendingList(null)
              }}
            >
              {t('importWords')}
            </button>
            <button
              className="px-3 py-2 text-muted hover:text-ink"
              onClick={() => setPendingList(null)}
            >
              {t('cancel')}
            </button>
          </div>
        </div>
      )}

      {pendingImport && (
        <div className="mt-3 rounded-xl border border-line bg-surface p-4 text-sm" role="dialog">
          <p className="font-medium">
            {tp('importAs', pendingImport.items.length, pendingImport.name)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="rounded-lg bg-accent px-3 py-2 font-medium text-surface hover:opacity-90"
              onClick={() => finishImport(false)}
            >
              {t('myOwnWords')}
            </button>
            <button
              className="rounded-lg border border-line px-3 py-2 font-medium hover:bg-surface-2"
              onClick={() => finishImport(true)}
            >
              {t('newWordsToLearn')}
            </button>
            <button
              className="px-3 py-2 text-muted hover:text-ink"
              onClick={() => setPendingImport(null)}
            >
              {t('cancel')}
            </button>
          </div>
          <p className="mt-2 text-muted">{t('importHelp')}</p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t('filterByStatus')}>
        {filters
          .filter((name) => name !== 'forgotten' || counts.forgotten > 0 || filter === name)
          .map((name) => (
            <button
              key={name}
              aria-pressed={filter === name}
              className={`rounded-full px-3 py-1 text-sm ${
                filter === name
                  ? 'bg-ink text-surface'
                  : 'border border-line bg-surface text-muted hover:text-ink'
              }`}
              onClick={() => setFilter(name)}
            >
              {t(statusLabels[name])} <span className="font-normal">{counts[name]}</span>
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
              aria-label={t('selectAllShown')}
            />
            {selectedWords.length > 0 ? (
              <>
                <span>{t('selectedCount', selectedWords.length)}</span>
                {confirmDelete ? (
                  <>
                    <span className="font-medium text-again">
                      {tp('confirmDeleteWords', selectedWords.length)}
                    </span>
                    <button
                      className="rounded-md bg-again px-2 py-1 font-medium text-surface"
                      onClick={deleteSelected}
                    >
                      {tp('deleteWordsNow', selectedWords.length)}
                    </button>
                    <button className="hover:text-ink" onClick={() => setConfirmDelete(false)}>
                      {t('cancel')}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="rounded-md px-2 py-1 font-medium text-again hover:bg-again/10"
                      onClick={deleteSelected}
                    >
                      {t('deleteCount', selectedWords.length)}
                    </button>
                    <button className="hover:text-ink" onClick={() => setSelected(new Set())}>
                      {t('clear')}
                    </button>
                  </>
                )}
              </>
            ) : (
              <span>{t('selectAll')}</span>
            )}
          </div>
          <ul className="mt-1 space-y-2">
            {words.slice(0, shownCount).map((item) => (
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
          {left > 0 && (
            <button
              className="mt-3 w-full rounded-xl border border-line bg-surface py-2 text-sm font-medium text-muted hover:text-ink"
              onClick={() => setShownCount((count) => count + pageSize)}
            >
              {t('showMore', Math.min(pageSize, left), left)}
            </button>
          )}
        </>
      ) : (
        <div className="mt-16 text-center text-muted">
          <p>{history.length ? t('noWordsMatch') : t('noWordsYetSelect')}</p>
          {history.length > 0 && query.trim() && (
            <div className="mt-4 flex justify-center gap-2">
              <button
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:opacity-90 disabled:opacity-50"
                disabled={adding}
                onClick={() => addText(query)}
              >
                {t('addSearched', cleanSelection(query))}
              </button>
              <button
                className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2"
                onClick={() => setQuery('')}
              >
                {t('clearSearch')}
              </button>
            </div>
          )}
        </div>
      )}

      {message && (
        <div
          className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-4 rounded-lg bg-ink px-4 py-3 text-sm text-surface shadow-pop"
          role="status"
          onMouseEnter={holdMessage}
          onMouseLeave={hideLater}
          onFocus={holdMessage}
          onBlur={hideLater}
        >
          <span>{message.text}</span>
          {message.onUndo && (
            <button
              className="font-semibold text-accent-soft hover:underline"
              onClick={message.onUndo}
            >
              {t('undo')}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
