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
