import { expect, it } from 'vitest'
import { readWordFile } from './wordFile'

it('reads one word per line, with an optional meaning after a tab, semicolon or comma', () => {
  const text = '﻿Haus\n  Baum ,  tree \n\n# a comment\nFernweh\twanderlust, longing\nRat;advice\n'
  expect(readWordFile(text)).toEqual({
    items: [],
    words: [
      { text: 'Haus' },
      { text: 'Baum', meaning: 'tree' },
      { text: 'Fernweh', meaning: 'wanderlust, longing' },
      { text: 'Rat', meaning: 'advice' },
    ],
  })
})

it('reads a Dicto export, and bare words from a JSON list', () => {
  const saved = { text: 'apple', translation: { trans: 'táo' }, timestamp: 1 }
  const text = JSON.stringify([saved, 'Haus', { text: 'Baum', meaning: 'tree' }, { note: 1 }])
  expect(readWordFile(text)).toEqual({
    items: [saved],
    words: [{ text: 'Haus' }, { text: 'Baum', meaning: 'tree' }],
  })
})

it('skips the same word twice and lines too long to be a word', () => {
  expect(readWordFile(`Haus\nhaus\n${'x'.repeat(120)}`).words).toEqual([{ text: 'Haus' }])
})
