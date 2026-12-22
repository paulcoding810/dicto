import { expect, it } from 'vitest'
import { googleLanguage, languageFor } from './languages'

it('maps browser languages to translation languages', () => {
  expect(languageFor('de-DE')).toBe('de')
  expect(languageFor('vi')).toBe('vi')
  expect(languageFor('pt-BR')).toBe('pt')
  expect(languageFor('zh-CN')).toBe('zh-CN')
  expect(languageFor('zh-TW')).toBe('zh-TW')
  expect(languageFor('zh-HK')).toBe('zh-TW')
  expect(languageFor('he-IL')).toBe('iw')
  expect(languageFor('nb-NO')).toBe('no')
  expect(languageFor('fil')).toBe('tl')
})

it('falls back to English for unknown languages', () => {
  expect(languageFor('xx-YY')).toBe('en')
  expect(languageFor(undefined)).toBe('en')
})

it("names languages in the reader's own language", async () => {
  const { languageName, languageOptions } = await import('./languages')
  expect(languageName('de', 'vi')).toBe('Tiếng Đức')
  expect(languageName('de', 'de')).toBe('Deutsch')
  expect(languageName('iw', 'en')).toBe('Hebrew')
  expect(languageName('zh-TW', 'en')).toMatch(/Traditional/)
  expect(languageName('xx', 'en')).toBe('XX')

  const options = languageOptions('de')
  expect(options).toContainEqual(['de', 'Deutsch'])
  const names = options.map(([, name]) => name)
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'de')))
})

it('gives Google a source language for a full page language tag', () => {
  expect(googleLanguage('de-DE')).toBe('de')
  expect(googleLanguage('zh-TW')).toBe('zh-TW')
  expect(googleLanguage('zh-Hant-TW')).toBe('zh-TW')
  expect(googleLanguage('zh-Hans-CN')).toBe('zh-CN')
  expect(googleLanguage('zh-MO')).toBe('zh-TW')
  expect(googleLanguage('zh-tw')).toBe('zh-TW')
  expect(googleLanguage('he-IL')).toBe('iw')
})
