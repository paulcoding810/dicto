import { describe, expect, it } from 'vitest'
import {
  dueItems,
  firstReviewDue,
  formatDuration,
  migrateHistory,
  newCard,
  nextDue,
  review,
  startOfDay,
  status,
} from './srs'

const day = 864e5
const now = new Date(2026, 11, 12, 15, 0).getTime()
const item = (text, srs) => ({ text, translation: { trans: text }, timestamp: 1, srs })

describe('review', () => {
  it('schedules a new card 1 day out on good and 4 days on easy', () => {
    expect(review(newCard(now), 'good', now).interval).toBe(1)
    expect(review(newCard(now), 'hard', now).interval).toBe(1)
    expect(review(newCard(now), 'easy', now).interval).toBe(4)
  })

  it('grows intervals by ease on later good reviews', () => {
    let card = review(newCard(now), 'good', now)
    card = review(card, 'good', card.due)
    expect(card.interval).toBe(3)
    card = review(card, 'good', card.due)
    expect(card.interval).toBe(8)
    expect(card.due).toBe(card.last + 8 * day)
  })

  it('always moves at least one day forward, even on hard', () => {
    const card = { ...newCard(now), interval: 1, reps: 1, ease: 1.3, last: now }
    expect(review(card, 'hard', now).interval).toBe(2)
  })

  it('relearns in 10 minutes on again and counts a lapse', () => {
    const learned = { ...newCard(now), interval: 10, reps: 3, last: now }
    const card = review(learned, 'again', now)
    expect(card.due - now).toBe(10 * 60e3)
    expect(card).toMatchObject({ interval: 0, reps: 0, lapses: 1, ease: 2.3 })
  })

  it('never lets ease drop below 1.3', () => {
    let card = newCard(now)
    for (let i = 0; i < 10; i++) card = review(card, 'again', now)
    expect(card.ease).toBe(1.3)
    expect(card.lapses).toBe(0)
  })

  it('marks the card introduced on its first review only', () => {
    const first = review(newCard(now), 'good', now)
    expect(first.introduced).toBe(now)
    expect(review(first, 'good', now + day).introduced).toBe(now)
  })
})

describe('status', () => {
  it('is new, learning, then mature', () => {
    expect(status(newCard(now))).toBe('new')
    expect(status(review(newCard(now), 'good', now))).toBe('learning')
    expect(status({ ...newCard(now), last: now, interval: 21 })).toBe('mature')
  })
})

describe('dueItems', () => {
  it('lists due reviews before new cards and skips future cards', () => {
    const history = [
      item('fresh', newCard(now - 1)),
      item('review', { ...newCard(now - 5), last: now - day, interval: 1, reps: 1 }),
      item('later', newCard(now + day)),
      item('old'),
    ]
    expect(dueItems(history, now).map((i) => i.text)).toEqual(['review', 'fresh'])
  })

  it('limits new cards by what was already introduced today', () => {
    const introduced = { ...newCard(now), last: now, introduced: now, due: now + day }
    const history = [
      item('a', introduced),
      item('b', introduced),
      ...['c', 'd', 'e'].map((text) => item(text, newCard(now - 1))),
    ]
    expect(dueItems(history, now, 3).map((i) => i.text)).toEqual(['c'])
  })
})

describe('migrateHistory', () => {
  it('spreads old items over days, newest first, and keeps existing cards', () => {
    const existing = item('kept', review(newCard(now), 'good', now - day))
    const history = [item('a'), existing, item('b'), item('c')]
    const migrated = migrateHistory(history, now, 2)

    expect(migrated[1]).toBe(existing)
    expect(migrated.map((i) => i.srs.due)).toEqual([
      startOfDay(now),
      existing.srs.due,
      startOfDay(now),
      startOfDay(now) + day,
    ])
    expect(dueItems(migrated, now, 2).map((i) => i.text)).toEqual(['kept', 'a', 'b'])
  })
})

it('formats durations compactly', () => {
  expect(formatDuration(10 * 60e3)).toBe('10m')
  expect(formatDuration(3 * 36e5)).toBe('3h')
  expect(formatDuration(day - 1000)).toBe('1d')
  expect(formatDuration(59.9 * 60e3)).toBe('1h')
  expect(formatDuration(4 * day)).toBe('4d')
  expect(formatDuration(90 * day)).toBe('3mo')
  expect(formatDuration(800 * day)).toBe('2y')
})

it('schedules the first review for tomorrow', () => {
  expect(firstReviewDue(now)).toBe(startOfDay(now) + day)
})

describe('reviews done late', () => {
  // reviewed 10 days ago with a 10-day interval, so due today; or 14 days overdue
  const onTime = { ...newCard(now), interval: 10, ease: 2.5, reps: 3, last: now - 10 * day }
  const late = { ...onTime, last: now - 24 * day }

  it('gives Good credit for half the extra days a remembered card waited', () => {
    expect(review(onTime, 'good', now).interval).toBe(25)
    expect(review(late, 'good', now).interval).toBe(43)
  })

  it('gives Easy credit for all of them, and Hard none', () => {
    expect(review(late, 'easy', now).interval).toBe(Math.round(24 * 2.65 * 1.3))
    expect(review(late, 'hard', now).interval).toBe(review(onTime, 'hard', now).interval)
  })
})

it('can limit the queue to one language', () => {
  const inLang = (text, src) => ({
    ...item(text, newCard(now - 1)),
    translation: { trans: text, src },
  })
  const history = [inLang('Hund', 'de'), inLang('chat', 'fr'), inLang('Katze', 'de')]
  expect(dueItems(history, now, 20, 'de').map((i) => i.text)).toEqual(['Hund', 'Katze'])
  expect(dueItems(history, now, 20).map((i) => i.text)).toHaveLength(3)
})

it('finds the next due word in one language', () => {
  const inLang = (text, due, src) => ({ ...item(text, newCard(due)), translation: { src } })
  const history = [inLang('Hund', now - day, 'de'), inLang('chat', now + day, 'fr')]
  expect(nextDue(history)).toBe(now - day)
  expect(nextDue(history, 'fr')).toBe(now + day)
})
