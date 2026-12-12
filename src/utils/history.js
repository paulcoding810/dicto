import { firstReviewDue, newCard } from './srs'

// puts a looked-up word at the top; a repeated word keeps its review progress
export function addToHistory(history, text, translation, now) {
  const existing = history.find((item) => item.text === text)
  const srs = existing?.srs ?? newCard(firstReviewDue(now))
  return {
    history: [
      { text, translation, timestamp: now, srs },
      ...history.filter((item) => item.text !== text),
    ],
    saved: { isNew: !existing, due: srs.due },
  }
}
