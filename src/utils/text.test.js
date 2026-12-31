import { expect, it } from 'vitest'
import { cleanSelection, forSearch, looksLikeSentence } from './text'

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

it('tells sentences apart from words and phrases worth learning', () => {
  for (const phrase of [
    'serendipity',
    'take for granted',
    'for granted.',
    'make a long story short',
    'He left. She stayed.',
    '电脑',
    '一石二鸟',
    'コンピューター',
    'มหาวิทยาลัย',
    'คอมพิวเตอร์',
    'ความสัมพันธ์',
    'กระทรวงศึกษาธิการ',
    'ມະຫາວິທະຍາໄລ',
    'សាកលវិទ្យាល័យ',
  ]) {
    expect(looksLikeSentence(phrase), phrase).toBe(false)
  }
  for (const sentence of [
    'Although the government insisted the reforms were necessary, critics argued they came too late.',
    'The early bird catches the worm, or so they say',
    'She finally put the book down.',
    '我们明天一起去图书馆看书吧。',
    '我今天去图书馆看书。',
    '私は学校に行きます。',
    '今日はとても良い天気ですね。',
    'วันนี้อากาศดีมากเลยนะครับ',
  ]) {
    expect(looksLikeSentence(sentence), sentence).toBe(true)
  }
})

it('matches text typed without accents or tone marks', () => {
  expect(forSearch('Nghĩa')).toBe(forSearch('nghia'))
  expect(forSearch('café')).toBe('cafe')
  expect(forSearch('Đường')).toBe('duong')
  expect(forSearch('Straße')).toBe('straße')
  expect(forSearch(null)).toBe('')
})
