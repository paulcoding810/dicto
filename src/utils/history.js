import { firstReviewDue, newCard } from './srs'

export const sameWord = (a, b) => a.toLowerCase() === b.toLowerCase()

const capitals = (text) => text.replace(/[^\p{Lu}]/gu, '').length

// puts a looked-up word at the top; a repeated word keeps its review progress
// context is where the word was met: { sentence, title, url }; the newest one is kept
const keptContexts = 3

// every context a card was met in, newest first; older cards kept a single one
export function contextsOf(item) {
  return item.contexts ?? (item.context ? [item.context] : [])
}

// meaning is the sense the reader chose to learn, kept over Google's main translation
export function addToHistory(history, text, translation, now, context = null, meaning = null) {
  const existing = history.find((item) => sameWord(item.text, text))
  const previous = existing ? contextsOf(existing) : []
  const contexts = context
    ? [context, ...previous.filter((other) => other.sentence !== context.sentence)].slice(
        0,
        keptContexts,
      )
    : previous
  const srs = existing?.srs ?? newCard(firstReviewDue(now))
  const chosen = meaning ?? existing?.meaning
  // "Harbour" at the start of a sentence and "harbour" are one word; keep the plainer form
  const kept = existing && capitals(existing.text) < capitals(text) ? existing.text : text
  return {
    history: [
      {
        text: kept,
        translation,
        timestamp: now,
        srs,
        ...(chosen && { meaning: chosen }),
        // context stays the newest one, for code and exports from before contexts existed
        ...(contexts.length > 0 && { context: contexts[0], contexts }),
      },
      ...history.filter((item) => !sameWord(item.text, text)),
    ],
    saved: {
      isNew: !existing,
      reviewed: srs.last != null,
      due: srs.due,
      ...(chosen && { meaning: chosen }),
    },
  }
}
