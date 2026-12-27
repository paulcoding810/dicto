import { expect, it } from 'vitest'
import { addToHistory } from './history'
import { newCard, review } from './srs'

const day = 864e5
const now = new Date(2026, 11, 12, 15, 0).getTime()
const word = (i) => ({
  text: `word${i}`,
  translation: { trans: `từ ${i}` },
  timestamp: now - i * 1000,
  srs: newCard(now),
})

it('keeps every saved word, however many there are', () => {
  const history = Array.from({ length: 1500 }, (_, i) => word(i))
  const { history: updated } = addToHistory(history, 'harbour', { trans: 'bến cảng' }, now)

  expect(updated).toHaveLength(1501)
  expect(updated[0].text).toBe('harbour')
  expect(updated.at(-1).text).toBe('word1499')
})

it('keeps imported words at the end of a long list', () => {
  const history = [
    ...Array.from({ length: 1000 }, (_, i) => word(i)),
    ...Array.from({ length: 300 }, (_, i) => ({ ...word(i), text: `imported${i}` })),
  ]
  const { history: updated } = addToHistory(history, 'squall', { trans: 'cơn gió' }, now)

  expect(updated.filter((item) => item.text.startsWith('imported'))).toHaveLength(300)
})

it('gives a new word a card due tomorrow', () => {
  const { history, saved } = addToHistory([], 'harbour', { trans: 'bến cảng' }, now)

  expect(saved).toEqual({ isNew: true, reviewed: false, due: history[0].srs.due })
  expect(history[0].srs.due).toBeGreaterThan(now)
})

it('moves a repeated word to the top and keeps its progress', () => {
  const learned = { ...word(5), srs: review(newCard(now), 'good', now - day) }
  const { history, saved } = addToHistory([word(1), learned], 'word5', { trans: 'mới' }, now)

  expect(history.map((item) => item.text)).toEqual(['word5', 'word1'])
  expect(history[0].srs).toEqual(learned.srs)
  expect(history[0].translation).toEqual({ trans: 'mới' })
  expect(saved.isNew).toBe(false)
})

it('treats a different case as the same word and keeps its progress', () => {
  const learned = { ...word(1), text: 'berlin', srs: review(newCard(now), 'good', now - day) }
  const { history, saved } = addToHistory([learned], 'Berlin', { trans: 'Béc-lin' }, now)

  expect(history).toHaveLength(1)
  expect(history[0].srs).toEqual(learned.srs)
  expect(saved.isNew).toBe(false)
})

it('keeps the form with fewer capitals when two forms meet', () => {
  const first = addToHistory([], 'Harbour', { trans: 'bến cảng' }, now).history
  expect(first[0].text).toBe('Harbour')
  expect(addToHistory(first, 'harbour', { trans: 'bến cảng' }, now).history[0].text).toBe('harbour')

  const proper = addToHistory([], 'Berlin', { trans: 'Béc-lin' }, now).history
  expect(addToHistory(proper, 'Berlin', { trans: 'Béc-lin' }, now).history[0].text).toBe('Berlin')
})

it('says whether a repeated word has been reviewed before', () => {
  const unreviewed = addToHistory([word(1)], 'word1', { trans: 'x' }, now).saved
  const learned = { ...word(2), srs: review(newCard(now), 'good', now - day) }
  const reviewed = addToHistory([learned], 'word2', { trans: 'x' }, now).saved

  expect(unreviewed.reviewed).toBe(false)
  expect(reviewed.reviewed).toBe(true)
})

it('keeps the newest context a word was met in', () => {
  const first = { sentence: 'The harbour was calm.', title: 'A', url: 'https://a.example/' }
  const second = { sentence: 'Ships left the harbour.', title: 'B', url: 'https://b.example/' }

  let { history } = addToHistory([], 'harbour', { trans: 'x' }, now, first)
  expect(history[0].context).toEqual(first)

  history = addToHistory(history, 'harbour', { trans: 'x' }, now, second).history
  expect(history[0].context).toEqual(second)

  history = addToHistory(history, 'harbour', { trans: 'x' }, now, null).history
  expect(history[0].context).toEqual(second)
})

it('keeps the last three different sentences a word was met in', () => {
  const met = (n) => ({
    sentence: `Sentence ${n} with harbour.`,
    title: `Page ${n}`,
    url: `https://p${n}.example/`,
  })
  let history = []
  for (const n of [1, 2, 2, 3, 4]) {
    history = addToHistory(history, 'harbour', { trans: 'x' }, now, met(n)).history
  }
  expect(history[0].contexts.map((c) => c.title)).toEqual(['Page 4', 'Page 3', 'Page 2'])
  expect(history[0].context.title).toBe('Page 4')
})

it('reads contexts from cards saved before several were kept', async () => {
  const { contextsOf } = await import('./history')
  const one = { sentence: 'Old.', title: 'Old', url: 'https://old.example/' }
  expect(contextsOf({ context: one })).toEqual([one])
  expect(contextsOf({})).toEqual([])
})

it('keeps the meaning a reader chose when the word is looked up again', () => {
  const first = addToHistory([], 'bank', { trans: 'ngân hàng' }, now, null, 'bờ sông')
  expect(first.history[0]).toMatchObject({
    translation: { trans: 'ngân hàng' },
    meaning: 'bờ sông',
  })

  const again = addToHistory(first.history, 'bank', { trans: 'ngân hàng' }, now + day)
  expect(again.history[0].meaning).toBe('bờ sông')
  expect(again.saved.meaning).toBe('bờ sông')

  const plain = addToHistory([], 'harbour', { trans: 'bến cảng' }, now)
  expect(plain.history[0]).not.toHaveProperty('meaning')
})
