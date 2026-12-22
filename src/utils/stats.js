const day = 864e5
const keepDays = 366

const pad = (n) => String(n).padStart(2, '0')

export function dayKey(now) {
  const date = new Date(now)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function reviewsOn(log, now) {
  return log[dayKey(now)] ?? 0
}

// adds (or with -1 takes back) one review on today's date, dropping days older than a year
export function addReview(log, now, delta = 1) {
  const oldest = dayKey(now - keepDays * day)
  const kept = Object.fromEntries(Object.entries(log).filter(([key]) => key >= oldest))
  const count = Math.max(0, reviewsOn(kept, now) + delta)
  return { ...kept, [dayKey(now)]: count }
}

// days in a row with a review; today still counts as alive before the first review
export function streak(log, now) {
  // walk calendar dates, not 24 h steps, since days around a clock change are 23 or 25 h long
  const date = new Date(now)
  date.setHours(12, 0, 0, 0)
  if (reviewsOn(log, date.getTime()) === 0) date.setDate(date.getDate() - 1)
  let days = 0
  while (reviewsOn(log, date.getTime()) > 0) {
    days++
    date.setDate(date.getDate() - 1)
  }
  return days
}

// reviews still needed today to reach the daily goal; with no goal (0) there is no limit
export function goalLeft(goal, log, now) {
  return goal > 0 ? Math.max(0, goal - reviewsOn(log, now)) : Infinity
}
