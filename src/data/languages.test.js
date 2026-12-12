import { expect, it } from 'vitest'
import { languageFor } from './languages'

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
