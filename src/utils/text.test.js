import { expect, it } from 'vitest'
import { cleanSelection } from './text'

it('strips punctuation around a single word', () => {
  expect(cleanSelection('harbour,')).toBe('harbour')
  expect(cleanSelection('"harbour."')).toBe('harbour')
  expect(cleanSelection('(resilient);')).toBe('resilient')
  expect(cleanSelection('¿Qué?')).toBe('Qué')
  expect(cleanSelection('«bonjour»')).toBe('bonjour')
  expect(cleanSelection('word…')).toBe('word')
})

it('keeps punctuation that belongs to the word', () => {
  expect(cleanSelection('U.S.')).toBe('U.S.')
  expect(cleanSelection("don't")).toBe("don't")
  expect(cleanSelection('well-known')).toBe('well-known')
  expect(cleanSelection('C++')).toBe('C++')
})

it('only strips quotes and brackets around a sentence', () => {
  expect(cleanSelection('"Prices rose quickly."')).toBe('Prices rose quickly.')
  expect(cleanSelection('¿Dónde está?')).toBe('¿Dónde está?')
})

it('strips a three-dot ellipsis after a word', () => {
  expect(cleanSelection('word...')).toBe('word')
  expect(cleanSelection('Hmm...')).toBe('Hmm')
  expect(cleanSelection('wait...?')).toBe('wait')
})

it('strips French-spaced punctuation after a word', () => {
  expect(cleanSelection('bonjour !')).toBe('bonjour')
  expect(cleanSelection('bonjour !')).toBe('bonjour')
  expect(cleanSelection('mot ?')).toBe('mot')
  expect(cleanSelection('voilà :')).toBe('voilà')
  expect(cleanSelection('« bonjour »')).toBe('bonjour')
})

it('keeps the punctuation of a spaced French sentence', () => {
  expect(cleanSelection('Où est-il ?')).toBe('Où est-il ?')
})
