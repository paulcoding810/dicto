import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it } from 'vitest'
import { t, tp } from './i18n'
import { tx } from './tx'
import { useMessages } from './test/setup'

const read = (lang) => JSON.parse(readFileSync(`public/_locales/${lang}/messages.json`, 'utf8'))
const en = read('en')
const vi = read('vi')
const placeholders = (message) =>
  [...message.matchAll(/\$(\d)/g)]
    .map((m) => m[1])
    .sort()
    .join()

afterEach(() => useMessages(en))

it('has every English message in Vietnamese, with the same placeholders', () => {
  const needed = Object.keys(en)
  expect(needed.filter((key) => !(key in vi))).toEqual([])
  for (const key of needed) {
    expect(placeholders(vi[key].message), key).toBe(placeholders(en[key].message))
  }
  expect(Object.keys(vi).filter((key) => !(key in en))).toEqual([])
})

it('fills in substitutions', () => {
  expect(t('addedWord', 'harbour', 'bến cảng')).toBe('Added “harbour” · bến cảng')
})

it('picks plural forms by language', () => {
  expect(tp('wordsCount', 1)).toBe('1 word')
  expect(tp('wordsCount', 3)).toBe('3 words')
  useMessages(vi, 'vi')
  expect(tp('wordsCount', 1)).toBe('1 từ')
})

it('places elements inside a sentence', () => {
  const html = renderToStaticMarkup(tx('addedWord', <b>harbour</b>, 'bến cảng'))
  expect(html).toBe('Added “<b>harbour</b>” · bến cảng')
})
