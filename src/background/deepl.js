// DeepL, used when the user adds their own API key in Settings

export const deeplOrigins = ['https://api-free.deepl.com/*', 'https://api.deepl.com/*']

// free-plan keys end in ":fx" and have their own endpoint
export function deeplHost(key) {
  return key.trim().endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com'
}

// DeepL wants a regional variant for a few targets
const preferred = { en: 'EN-US', pt: 'PT-BR', 'zh-CN': 'ZH-HANS', 'zh-TW': 'ZH-HANT', no: 'NB' }

// the DeepL target for a Google language code, or null when DeepL doesn't offer it
export function deeplTarget(target, supported) {
  const candidates = [preferred[target], target.toUpperCase(), target.split('-')[0].toUpperCase()]
  return candidates.find((code) => code && supported.includes(code)) ?? null
}

async function request(key, path, init = {}) {
  const response = await fetch(`${deeplHost(key)}${path}`, {
    ...init,
    headers: {
      Authorization: `DeepL-Auth-Key ${key.trim()}`,
      // DeepL rejects a GET that claims a JSON body
      ...(init.body && { 'Content-Type': 'application/json' }),
    },
  })
  // the code names the message Settings shows for it
  const fail = (code, message) =>
    Object.assign(new Error(message), { code, status: response.status })
  if (response.status === 403) throw fail('deeplRejected', 'DeepL rejected the key')
  if (response.status === 456) throw fail('deeplQuota', 'The monthly DeepL quota is used up')
  if (!response.ok) throw fail('deeplError', `DeepL error ${response.status}`)
  return response.json()
}

// sourceLang is only given when the reader picked it; DeepL detects the language otherwise
export async function deeplTranslate(text, targetLang, key, sourceLang) {
  const { translations } = await request(key, '/v2/translate', {
    method: 'POST',
    body: JSON.stringify({ text: [text], target_lang: targetLang, source_lang: sourceLang }),
  })
  const [first] = translations
  return { text: first.text, source: first.detected_source_language.toLowerCase() }
}

export async function checkDeepLKey(key) {
  const [usage, languages] = await Promise.all([
    request(key, '/v2/usage'),
    request(key, '/v2/languages?type=target'),
  ])
  return {
    used: usage.character_count,
    limit: usage.character_limit,
    targets: languages.map((language) => language.language),
  }
}
