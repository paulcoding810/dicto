import en from '../public/_locales/en/messages.json'

// English text from the file, for places without chrome.i18n such as unit tests
function fallback(key, substitutions) {
  const message = en[key]?.message
  if (message == null) return key
  return message.replace(/\$(\d)|\$\$/g, (match, index) =>
    index ? (substitutions[index - 1] ?? '') : '$',
  )
}

// a message in the browser's language, with $1…$9 filled in
export function t(key, ...substitutions) {
  const values = substitutions.map(String)
  return globalThis.chrome?.i18n?.getMessage?.(key, values) || fallback(key, values)
}

function locale() {
  return globalThis.chrome?.i18n?.getUILanguage?.() ?? navigator.language
}

// a message with a count, from key_one or key_other depending on the language's plural rules
export function tp(key, count, ...substitutions) {
  const form = new Intl.PluralRules(locale()).select(count) === 'one' ? 'one' : 'other'
  return t(`${key}_${form}`, count, ...substitutions)
}
