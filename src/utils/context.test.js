import { expect, it } from 'vitest'
import { highlight, pageSource, sentenceAround } from './context'

const around = (text, word) => {
  const start = text.indexOf(word)
  return sentenceAround(text, start, start + word.length)
}

it('finds the sentence that contains the selection', () => {
  const text = 'Prices rose. The boats waited in the harbour all night. Old studios were torn down.'
  expect(around(text, 'harbour')).toBe('The boats waited in the harbour all night.')
  expect(around(text, 'Prices')).toBe('Prices rose.')
  expect(around(text, 'studios')).toBe('Old studios were torn down.')
})

it('handles question marks, line breaks and other scripts', () => {
  expect(around('Où est le port ? Il est là.', 'port')).toBe('Où est le port ?')
  expect(around('First line\nSecond line with word\nThird', 'word')).toBe('Second line with word')
  expect(around('今日は雨です。港に船がいる。', '港')).toBe('港に船がいる。')
})

it('shortens a very long sentence around the word', () => {
  const long = `${'filler words here '.repeat(20)}the harbour ${'more filler words '.repeat(20)}end.`
  const sentence = around(long, 'harbour')
  expect(sentence.length).toBeLessThanOrEqual(242)
  expect(sentence).toContain('harbour')
  expect(sentence.startsWith('…')).toBe(true)
  expect(sentence.endsWith('…')).toBe(true)
})

it('gives no context when the selection is the whole sentence', () => {
  const text = 'The boats waited. Prices rose quickly.'
  expect(around(text, 'Prices rose quickly.')).toBeNull()
  expect(around(text, 'The boats waited. Prices rose quickly.')).toBeNull()
})

it('marks every case-insensitive match of the word', () => {
  expect(highlight('Harbour lights in the harbour.', 'harbour')).toEqual([
    { text: 'Harbour', match: true },
    { text: ' lights in the ', match: false },
    { text: 'harbour', match: true },
    { text: '.', match: false },
  ])
  expect(highlight('No match here.', 'boat')).toEqual([{ text: 'No match here.', match: false }])
})

it('keeps only the address of a page, not its query or fragment', () => {
  expect(
    pageSource(
      { origin: 'https://news.example', pathname: '/a/b', search: '?token=1', hash: '#x' },
      ' Title ',
    ),
  ).toEqual({ url: 'https://news.example/a/b', title: 'Title' })
})
