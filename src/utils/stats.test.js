import { expect, it } from 'vitest'
import { addReview, dayKey, reviewsOn, streak } from './stats'

const day = 864e5
const now = new Date(2026, 11, 14, 21, 0).getTime()

it('keys days by local date', () => {
  expect(dayKey(now)).toBe('2026-12-14')
  expect(dayKey(new Date(2026, 0, 5, 0, 30).getTime())).toBe('2026-01-05')
})

it('counts reviews per day and can take one back', () => {
  let log = addReview({}, now)
  log = addReview(log, now)
  log = addReview(log, now - day)
  expect(reviewsOn(log, now)).toBe(2)
  expect(reviewsOn(addReview(log, now, -1), now)).toBe(1)
  expect(reviewsOn(addReview({}, now, -1), now)).toBe(0)
})

it('keeps only the last year of days', () => {
  const log = addReview({ '2024-01-01': 3 }, now)
  expect(Object.keys(log)).toEqual(['2026-12-14'])
})

it('counts a streak of days in a row, alive until today ends', () => {
  const days = (...ago) => Object.fromEntries(ago.map((n) => [dayKey(now - n * day), 1]))
  expect(streak({}, now)).toBe(0)
  expect(streak(days(0), now)).toBe(1)
  expect(streak(days(0, 1, 2), now)).toBe(3)
  expect(streak(days(1, 2), now)).toBe(2)
  expect(streak(days(0, 2, 3), now)).toBe(1)
  expect(streak(days(2, 3), now)).toBe(0)
})
