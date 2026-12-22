// Chrome's built-in translator, used when Google can't be reached. Firefox has none.

// Google's codes for a few languages differ from the BCP 47 tags Chrome expects
const chromeCodes = { 'zh-CN': 'zh', 'zh-TW': 'zh-Hant', iw: 'he', jw: 'jv', tl: 'fil' }

const timeLimit = 15000
const downloadTimeLimit = 120000

function withTimeLimit(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), ms)),
  ])
}

// the extension's own detector needs no download; for a single word, the language
// declared around it is a better guess than detecting one word
async function detectLanguage(text, declared = document.documentElement.lang) {
  const { isReliable, languages } = await chrome.i18n.detectLanguage(text)
  const detected = languages?.[0]?.language
  const pageLanguage = declared?.split('-')[0]
  const language = isReliable ? detected : pageLanguage || detected
  return language && language !== 'und' ? language : null
}

// Returns a plain translation shaped like a parsed Google result, 'download' when the
// language model is missing (browsers only download one right after a click), or null.
export async function translateOnDevice(text, target, { download = false, language } = {}) {
  const { Translator } = globalThis
  if (!Translator) return null

  try {
    return await withTimeLimit(
      (async () => {
        const sourceLanguage = await detectLanguage(text, language)
        if (!sourceLanguage) return null
        const options = { sourceLanguage, targetLanguage: chromeCodes[target] ?? target }
        const availability = await Translator.availability(options)
        if (availability === 'unavailable') return null
        if (availability !== 'available') {
          if (!navigator.onLine) return null
          if (!download) return 'download'
        }
        const translator = await Translator.create(options)
        const trans = await translator.translate(text)
        return { trans, orig: text, src: sourceLanguage, onDevice: true }
      })(),
      download ? downloadTimeLimit : timeLimit,
    )
  } catch (error) {
    console.warn('On-device translation failed:', error)
    return null
  }
}
