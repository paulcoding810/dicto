import { t, tp } from '../i18n'
import { tx } from '../tx'
import { useEffect, useState } from 'react'
import DictoPopup, { SpeakerButton, speak } from '../contentScript/DictoPopup'
import {
  dueItems,
  formatDuration,
  isNew,
  nextDue,
  ratings,
  review,
  startOfDay,
  status,
} from '../utils/srs'
import { languageName, languageOf } from '../data/languages'
import { goalLeft, reviewsOn, streak } from '../utils/stats'
import { contextsOf } from '../utils/history'
import Context from './Context'
import { deleteItem, recordReview, restoreItem, startNewCards, updateCard } from './storage'

const ratingLabels = {
  again: 'ratingAgain',
  hard: 'ratingHard',
  good: 'ratingGood',
  easy: 'ratingEasy',
}

const ratingStyles = {
  again: 'text-again',
  hard: 'text-hard',
  good: 'text-good',
  easy: 'text-easy',
}

const isSame = (a, b) => a.timestamp === b.timestamp && a.text === b.text

// whether focus last moved by Tab rather than by a click or tap
let focusFromKeyboard = false
document.addEventListener(
  'keydown',
  (event) => event.key === 'Tab' && (focusFromKeyboard = true),
  true,
)
document.addEventListener('pointerdown', () => (focusFromKeyboard = false), true)

function isTyping(event) {
  return event.target.closest?.('input, textarea, select, [contenteditable]')
}

function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30e3)
    return () => clearInterval(timer)
  }, [])
  return [now, setNow]
}

export default function ReviewTab({
  history,
  newPerDay,
  autoSpeak,
  reviewLog = {},
  dailyGoal = 0,
  onBrowse,
  onSettings,
}) {
  const [now, setNow] = useNow()
  const [revealed, setRevealed] = useState(false)
  const [done, setDone] = useState(0)
  const [last, setLast] = useState(null)
  const [keepGoing, setKeepGoing] = useState(false)
  const [language, setLanguage] = useState('all')
  // extra new words the learner asked for after reaching today's limit
  const [extraNew, setExtraNew] = useState(0)

  // a language picker appears once the list holds more than one language
  const languages = [...new Set(history.filter((entry) => entry.srs).map(languageOf))]
  const reviewLanguage = languages.includes(language) ? language : 'all'
  const queue = dueItems(history, now, newPerDay + extraNew, reviewLanguage)
  const moreNew = dueItems(history, now, Infinity, reviewLanguage).length - queue.length
  const today = reviewsOn(reviewLog, now)
  const days = streak(reviewLog, now)
  // a daily goal pauses the session once reached, until the learner chooses to keep going
  const goalSet = dailyGoal > 0 && !keepGoing
  const left = goalLeft(dailyGoal, reviewLog, now)
  const goalDone = goalSet && left === 0 && queue.length > 0
  // an undone card comes back first, even if others are due earlier
  const item = goalDone
    ? null
    : (last?.undone && queue.find((other) => isSame(other, last.item))) || queue[0]
  const listen = () => item && speak(item.translation?.orig || item.text, item.translation?.src)

  // play each card once when it appears, not on every re-render
  const cardKey = item && `${item.timestamp}:${item.text}`
  useEffect(() => {
    if (autoSpeak && cardKey) listen()
  }, [autoSpeak, cardKey])

  const rate = async (rating) => {
    const reviewedAt = Date.now()
    setRevealed(false)
    setDone((count) => count + 1)
    setLast({ item, srs: item.srs, reviewedAt })
    await updateCard(item, review(item.srs, rating, reviewedAt))
    await recordReview(1, reviewedAt)
    setNow(reviewedAt)
  }

  const remove = async () => {
    setRevealed(false)
    setLast({ item, removed: true })
    await deleteItem(item)
  }

  const undo = async () => {
    if (!last || last.undone) return
    setRevealed(false)
    setLast({ ...last, undone: true })
    if (last.removed) {
      await restoreItem(last.item)
    } else {
      setDone((count) => count - 1)
      await updateCard(last.item, last.srs)
      await recordReview(-1, last.reviewedAt)
    }
    setNow(Date.now())
  }

  useEffect(() => {
    function onKeyDown(event) {
      if (isTyping(event) || event.metaKey || event.ctrlKey || event.altKey) return
      const confirm = event.key === ' ' || event.key === 'Enter'
      // a button, link or tab reached with the keyboard handles its own Space and Enter;
      // one that only kept focus after a mouse click doesn't
      const control = event.target.closest?.('button, a, [role="button"]')
      if (confirm && control && focusFromKeyboard) return
      if (event.key.toLowerCase() === 'r') {
        event.preventDefault()
        listen()
      } else if (event.key.toLowerCase() === 'z') {
        event.preventDefault()
        undo()
      } else if (!item) {
        return
      } else if (!revealed && confirm) {
        event.preventDefault()
        setRevealed(true)
      } else if (revealed && confirm) {
        event.preventDefault()
        // a held-down key must not rate the card it just revealed
        if (!event.repeat) rate('good')
      } else if (revealed && ['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault()
        rate(ratings[Number(event.key) - 1])
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  const undoLink = last && !last.undone && (
    <button className="font-medium text-accent hover:underline" onClick={undo}>
      {t('undo')}
    </button>
  )

  if (goalDone) {
    return (
      <section className="mx-auto mt-16 max-w-md text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-good/15 text-2xl text-good">
          ✓
        </div>
        <h2 className="text-xl font-semibold">{t('goalDoneTitle')}</h2>
        <p className="mt-2 text-muted">{tp('goalDoneText', today, queue.length)}</p>
        <div className="mt-6 flex justify-center gap-2">
          <button
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:opacity-90"
            onClick={() => setKeepGoing(true)}
          >
            {t('keepGoing')}
          </button>
          <button
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2"
            onClick={onBrowse}
          >
            {t('browseWords')}
          </button>
        </div>
        {undoLink && <p className="mt-4 text-sm text-muted">{tx('undoLastRating', undoLink)}</p>}
      </section>
    )
  }

  if (!item) {
    const next = nextDue(history, reviewLanguage)
    const otherLanguagesDue =
      reviewLanguage !== 'all' && dueItems(history, now, newPerDay + extraNew).length > 0
    // on the day words are saved, the next thing due is their first review
    const waiting = history.filter(
      (entry) =>
        entry.srs &&
        isNew(entry.srs) &&
        entry.srs.due > now &&
        (reviewLanguage === 'all' || languageOf(entry) === reviewLanguage),
    )
    const firstUp = next > now && waiting.some((entry) => entry.srs.due === next)
    // once today's new words are used up, starting more means learning more today
    const introducedToday = history.filter((entry) => entry.srs?.introduced >= startOfDay(now))
    const limitUsed = firstUp && introducedToday.length >= newPerDay + extraNew
    const extraForWaiting = Math.min(newPerDay, waiting.length)
    return (
      <section className="mx-auto mt-16 max-w-md text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-good/15 text-2xl text-good">
          ✓
        </div>
        <h2 className="text-xl font-semibold">
          {history.length ? t('allCaughtUp') : t('noWordsYet')}
        </h2>
        <p className="mt-2 text-muted">
          {history.length === 0
            ? t('noWordsText')
            : otherLanguagesDue
              ? t('otherLanguagesDue')
              : next && next > now
                ? [
                    today && tp('reviewedToday', today),
                    days > 1 && t('streakSentence', days),
                    limitUsed
                      ? tp('limitReached', newPerDay)
                      : firstUp
                        ? tp('waitingNew', waiting.length, formatDuration(next - now))
                        : t('nextReviewIn', formatDuration(next - now)),
                  ]
                    .filter(Boolean)
                    .join(' ')
                : tp('limitReached', newPerDay)}
        </p>
        {firstUp && !limitUsed && (
          <button
            className="mt-6 mr-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:opacity-90"
            onClick={() => startNewCards(waiting, now)}
          >
            {t('startNow')}
          </button>
        )}
        {limitUsed && moreNew === 0 && (
          <button
            className="mt-6 mr-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:opacity-90"
            onClick={() => {
              startNewCards(waiting, now)
              setExtraNew((count) => count + extraForWaiting)
            }}
          >
            {t('learnMoreToday', extraForWaiting)}
          </button>
        )}
        {moreNew > 0 && (
          <button
            className="mt-6 mr-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:opacity-90"
            onClick={() => setExtraNew((count) => count + Math.min(newPerDay, moreNew))}
          >
            {t('learnMoreToday', Math.min(newPerDay, moreNew))}
          </button>
        )}
        {reviewLanguage !== 'all' && (
          <button
            className="mt-6 mr-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:opacity-90"
            onClick={() => setLanguage('all')}
          >
            {t('reviewAllLanguages')}
          </button>
        )}
        {history.length > 0 && (
          <button
            className="mt-6 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2"
            onClick={onBrowse}
          >
            {t('browseWords')}
          </button>
        )}
        {undoLink && (
          <p className="mt-4 text-sm text-muted">
            {tx(last.removed ? 'undoLastRemoval' : 'undoLastRating', undoLink)}
          </p>
        )}
      </section>
    )
  }

  const word = item.translation?.orig || item.text
  const cardStatus = status(item.srs)

  return (
    <section className="mx-auto max-w-xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-muted">
        <span>
          {goalSet ? (
            <>
              {tx(
                'leftToday',
                <strong className="text-ink">{Math.min(queue.length, left)}</strong>,
              )}
              {queue.length > left && <> · {t('dueCount', queue.length)}</>}
            </>
          ) : (
            <>{tx('leftCount', <strong className="text-ink">{queue.length}</strong>)}</>
          )}
          {today > 0 && <> · {t('todayCount', today)}</>}
          {days > 1 && <> · {t('streakDays', days)}</>}
          {undoLink && <> · {undoLink}</>}
        </span>
        {languages.length > 1 && (
          <select
            className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink"
            value={reviewLanguage}
            onChange={(e) => setLanguage(e.target.value)}
            aria-label={t('reviewLanguage')}
          >
            <option value="all">{t('allLanguages')}</option>
            {languages.map((code) => (
              <option key={code} value={code}>
                {languageName(code)}
              </option>
            ))}
          </select>
        )}
        {/* on narrow screens the hint takes its own line instead of disappearing */}
        <span className="w-full text-xs sm:w-auto sm:text-sm">
          {revealed ? t('hintRevealed') : t('hintHidden')}
        </span>
      </div>

      <div className="h-1 overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${(done / (done + queue.length)) * 100}%` }}
        />
      </div>

      {!dailyGoal && queue.length > 50 && (
        <p className="mt-3 text-sm text-muted">
          {tx(
            'backlogHint',
            <button className="font-medium text-accent hover:underline" onClick={onSettings}>
              {t('setDailyGoal')}
            </button>,
          )}
        </p>
      )}

      <article className="mt-4 rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between">
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
              cardStatus === 'new' ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-muted'
            }`}
          >
            {cardStatus === 'new' ? t('newWord') : t('cardReview')}
          </span>
          <div className="flex items-center gap-3">
            {item.srs.lapses > 0 && (
              <span className="text-xs text-muted">{t('forgottenTimes', item.srs.lapses)}</span>
            )}
            <button
              className="rounded-md px-2 py-1 text-xs text-muted hover:bg-again/10 hover:text-again"
              onClick={remove}
              title={t('removeTitle')}
              aria-label={t('removeWord', item.text)}
            >
              {t('remove')}
            </button>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-center gap-2">
          <h2 className="break-words text-center text-3xl font-semibold sm:text-4xl">{word}</h2>
          <SpeakerButton
            text={word}
            lang={item.translation?.src}
            className="h-9 w-9"
            title={t('listenR')}
          />
        </div>
        {item.translation?.translit && (
          <p className="mt-1 text-center text-muted">/{item.translation.translit}/</p>
        )}
        <Context
          context={contextsOf(item)[item.srs.reps % Math.max(1, contextsOf(item).length)]}
          word={item.text}
          showSource={revealed}
          className="mx-auto mt-4 max-w-md text-center"
        />

        {revealed ? (
          <div className="mt-6 border-t border-line pt-6">
            <DictoPopup
              key={item.text}
              {...item.translation}
              text={item.text}
              meaning={item.meaning}
              variant="card"
            />
          </div>
        ) : (
          <button
            className="mt-8 w-full rounded-xl bg-accent px-4 py-3 font-semibold text-surface shadow-sm hover:opacity-90"
            onClick={() => setRevealed(true)}
          >
            {t('showAnswer')}
          </button>
        )}
      </article>

      {revealed && (
        <div className="mt-4 grid grid-cols-4 gap-2">
          {ratings.map((rating, index) => (
            <button
              key={rating}
              className="relative flex flex-col items-center rounded-xl border border-line bg-surface py-2.5 hover:bg-surface-2"
              onClick={() => rate(rating)}
              aria-keyshortcuts={String(index + 1)}
            >
              <span className={`text-sm font-semibold ${ratingStyles[rating]}`}>
                {t(ratingLabels[rating])}
              </span>
              <span className="text-xs text-muted">
                {formatDuration(review(item.srs, rating, now).due - now)}
              </span>
              <kbd
                className="absolute right-1.5 top-1.5 hidden rounded border border-line px-1 font-sans text-[10px] leading-4 text-muted sm:block"
                aria-hidden="true"
              >
                {index + 1}
              </kbd>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
