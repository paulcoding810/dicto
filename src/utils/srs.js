import { t } from '../i18n'

const minute = 60e3
const hour = 60 * minute
const day = 24 * hour

export const ratings = ['again', 'hard', 'good', 'easy']
export const defaultNewPerDay = 20

export function startOfDay(now) {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function newCard(due) {
  return { due, interval: 0, ease: 2.5, reps: 0, lapses: 0, last: null, introduced: null }
}

export function isNew(card) {
  return card.last == null
}

export function review(card, rating, now) {
  const reviewed = { ...card, last: now, introduced: card.introduced ?? now }

  if (rating === 'again') {
    return {
      ...reviewed,
      due: now + 10 * minute,
      interval: 0,
      ease: Math.max(1.3, card.ease - 0.2),
      reps: 0,
      lapses: card.reps > 0 ? card.lapses + 1 : card.lapses,
    }
  }

  const ease = Math.max(1.3, card.ease + { hard: -0.15, good: 0, easy: 0.15 }[rating])
  let interval
  if (card.reps === 0) {
    interval = { hard: 1, good: 1, easy: 4 }[rating]
  } else {
    // a card remembered after waiting past its due date earns some of that wait, as in Anki
    const delay = card.last ? Math.max(0, (now - card.last) / day - card.interval) : 0
    const base = Math.max(card.interval, 1) + { hard: 0, good: delay / 2, easy: delay }[rating]
    const factor = { hard: 1.2, good: ease, easy: ease * 1.3 }[rating]
    interval = Math.max(card.interval + 1, Math.round(base * factor))
  }

  return { ...reviewed, due: now + interval * day, interval, ease, reps: card.reps + 1 }
}

export function status(card) {
  if (isNew(card)) return 'new'
  return card.interval >= 21 ? 'mature' : 'learning'
}

// due reviews first, then new cards up to today's remaining new-card allowance
// optionally only for one language, as in a German-only session
export function dueItems(history, now, newPerDay = defaultNewPerDay, language = 'all') {
  const withCard = history.filter((item) => item.srs)
  const today = startOfDay(now)
  const introducedToday = withCard.filter((item) => item.srs.introduced >= today).length
  const byDue = (a, b) => a.srs.due - b.srs.due

  const inLanguage = withCard.filter((item) => inReviewLanguage(item, language))
  const reviews = inLanguage.filter((item) => !isNew(item.srs) && item.srs.due <= now).sort(byDue)
  const fresh = inLanguage
    .filter((item) => isNew(item.srs) && item.srs.due <= now)
    .sort(byDue)
    .slice(0, Math.max(0, newPerDay - introducedToday))

  return [...reviews, ...fresh]
}

function inReviewLanguage(item, language) {
  return language === 'all' || (item.translation?.src ?? 'unknown') === language
}

export function nextDue(history, language = 'all') {
  const dues = history
    .filter((item) => item.srs && inReviewLanguage(item, language))
    .map((item) => item.srs.due)
  return dues.length ? Math.min(...dues) : null
}

// give old history items cards, newest first, newPerDay per day starting today
export function migrateHistory(history, now, newPerDay = defaultNewPerDay) {
  let index = 0
  return history.map((item) => {
    if (item.srs) return item
    const due = startOfDay(now) + Math.floor(index++ / newPerDay) * day
    return { ...item, srs: newCard(due) }
  })
}

export function formatDuration(ms) {
  const minutes = Math.max(1, Math.round(ms / minute))
  if (minutes < 60) return t('durationMinutes', minutes)
  const hours = Math.round(ms / hour)
  if (hours < 24) return t('durationHours', hours)
  const days = Math.round(ms / day)
  if (days < 30) return t('durationDays', days)
  if (days < 365) return t('durationMonths', Math.round(days / 30))
  return t('durationYears', Math.round(days / 365))
}

export function firstReviewDue(now) {
  return startOfDay(now) + day
}
