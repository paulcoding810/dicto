import { afterAll, expect, it } from 'vitest'

// clocks change in New York on 2026-03-08 and 2026-11-01
const previousTz = process.env.TZ
process.env.TZ = 'America/New_York'
afterAll(() => {
  process.env.TZ = previousTz
})

const { streak } = await import('./stats')
const at = (local) => new Date(local).getTime()
const log = (...dates) => Object.fromEntries(dates.map((date) => [date, 1]))

it('counts every day across the spring clock change', () => {
  const days = log('2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09')
  expect(streak(days, at('2026-03-09T00:30:00'))).toBe(4)
  expect(streak(log('2026-03-07', '2026-03-08'), at('2026-03-09T00:30:00'))).toBe(2)
})

it('does not count a day twice across the autumn clock change', () => {
  expect(streak(log('2026-11-01', '2026-11-02'), at('2026-11-02T23:30:00'))).toBe(2)
})
