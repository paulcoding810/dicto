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
  let days = 0
  let cursor = reviewsOn(log, now) > 0 ? now : now - day
  while (reviewsOn(log, cursor) > 0) {
    days++
    cursor -= day
  }
  return days
}
