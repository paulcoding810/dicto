import { afterEach, expect, it, vi } from 'vitest'
import { checkDeepLKey, deeplHost, deeplTarget, deeplTranslate } from './deepl'

const json = (body, status = 200) => new Response(JSON.stringify(body), { status })

afterEach(() => vi.unstubAllGlobals())

it('uses the free endpoint for free keys', () => {
  expect(deeplHost('abc:fx')).toBe('https://api-free.deepl.com')
  expect(deeplHost(' abc ')).toBe('https://api.deepl.com')
})

it("maps Google's language codes to DeepL's supported targets", () => {
  const supported = ['EN-US', 'EN-GB', 'PT-BR', 'ZH-HANS', 'ZH-HANT', 'NB', 'DE', 'JA']
  expect(deeplTarget('en', supported)).toBe('EN-US')
  expect(deeplTarget('pt', supported)).toBe('PT-BR')
  expect(deeplTarget('zh-CN', supported)).toBe('ZH-HANS')
  expect(deeplTarget('zh-TW', supported)).toBe('ZH-HANT')
  expect(deeplTarget('no', supported)).toBe('NB')
  expect(deeplTarget('de', supported)).toBe('DE')
  expect(deeplTarget('vi', supported)).toBeNull()
})

it('translates with the key in the header and returns the detected language', async () => {
  const fetch = vi.fn(async () =>
    json({ translations: [{ detected_source_language: 'FR', text: 'night' }] }),
  )
  vi.stubGlobal('fetch', fetch)

  expect(await deeplTranslate('nuit', 'EN-US', 'key:fx')).toEqual({ text: 'night', source: 'fr' })
  const [url, options] = fetch.mock.calls[0]
  expect(url).toBe('https://api-free.deepl.com/v2/translate')
  expect(options.headers.Authorization).toBe('DeepL-Auth-Key key:fx')
  expect(JSON.parse(options.body)).toEqual({ text: ['nuit'], target_lang: 'EN-US' })
})

it('explains rejected keys and used-up quotas', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({ message: 'Forbidden' }, 403)),
  )
  await expect(deeplTranslate('nuit', 'EN-US', 'bad')).rejects.toThrow('DeepL rejected the key')

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({}, 456)),
  )
  await expect(deeplTranslate('nuit', 'EN-US', 'key')).rejects.toThrow('monthly DeepL quota')
})

it('checks a key and lists the languages it can translate into', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) =>
      url.endsWith('/v2/usage')
        ? json({ character_count: 1200, character_limit: 500000 })
        : json([{ language: 'DE' }, { language: 'EN-US' }]),
    ),
  )
  expect(await checkDeepLKey('key:fx')).toEqual({
    used: 1200,
    limit: 500000,
    targets: ['DE', 'EN-US'],
  })
})

// DeepL answers 400 to a GET that claims a JSON body
it('sends a JSON content type only with a body', async () => {
  const fetch = vi.fn(async (url) =>
    json(String(url).endsWith('/v2/usage') ? { character_count: 0, character_limit: 1 } : []),
  )
  vi.stubGlobal('fetch', fetch)
  await checkDeepLKey('key:fx')
  for (const [, options] of fetch.mock.calls) {
    expect(options.headers['Content-Type']).toBeUndefined()
  }

  fetch.mockImplementation(async () =>
    json({ translations: [{ detected_source_language: 'EN', text: 'x' }] }),
  )
  await deeplTranslate('a', 'DE', 'key:fx')
  expect(fetch.mock.calls.at(-1)[1].headers['Content-Type']).toBe('application/json')
})
